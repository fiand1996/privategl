import {
  ImageEditProviderProtocol,
  type TestImageEditProviderResult,
} from "@repo/contracts";
import {
  BadRequestError,
  ServiceUnavailableError,
} from "../../../common/errors/index.js";
import {
  buildBearerHeaders,
  decodeDataUriOrDownload,
  extractOpenAiModelIds,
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

interface ChatImagePart {
  type?: string;
  url?: string;
  image_url?: { url?: string } | string;
}

interface OpenRouterImageChatResponse {
  choices?: Array<{
    message?: {
      images?: ChatImagePart[];
      content?: string | ChatImagePart[];
    };
  }>;
  error?: { message?: string };
}

function extractImageUrlFromChatPart(part: ChatImagePart): string | undefined {
  if (typeof part.url === "string" && part.url.trim()) {
    return part.url.trim();
  }
  if (typeof part.image_url === "string" && part.image_url.trim()) {
    return part.image_url.trim();
  }
  if (
    typeof part.image_url === "object" &&
    part.image_url !== null &&
    typeof part.image_url.url === "string" &&
    part.image_url.url.trim()
  ) {
    return part.image_url.url.trim();
  }
  return undefined;
}

export class OpenRouterImageEditAdapter implements ImageEditProtocolAdapter {
  public readonly protocol = ImageEditProviderProtocol.OPENROUTER_IMAGE;

  public async editImage(
    config: ImageEditRuntimeConfig,
    { imageBuffer, mimeType, prompt }: PromptEditImageParams,
  ): Promise<PromptEditImageOutput> {
    if (!config.apiKey) {
      throw new ServiceUnavailableError("API key is required for OpenRouter Image");
    }

    const baseUrl = normalizeBaseUrl(config.baseUrl, this.protocol);
    const model = config.model.trim();
    const endpoint = `${baseUrl}/chat/completions`;
    const dataUri = `data:${mimeType};base64,${imageBuffer.toString("base64")}`;

    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers: buildBearerHeaders(config.apiKey, true),
        body: JSON.stringify({
          model,
          modalities: ["image", "text"],
          messages: [
            {
              role: "user",
              content: [
                { type: "image_url", image_url: { url: dataUri } },
                { type: "text", text: prompt },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(90_000),
      });
    } catch (err) {
      if (isTimeoutError(err)) {
        throw new ServiceUnavailableError("OpenRouter image edit request timed out");
      }
      throw new ServiceUnavailableError(`Failed to reach OpenRouter API at ${baseUrl}`);
    }

    const payload = (await res
      .json()
      .catch(() => null)) as OpenRouterImageChatResponse | null;

    if (!res.ok) {
      const apiMsg = payload?.error?.message?.trim();
      throw new BadRequestError(
        apiMsg
          ? `OpenRouter API error (${res.status}): ${apiMsg}`
          : `OpenRouter API failed with status ${res.status}`,
      );
    }

    const msg = payload?.choices?.[0]?.message;

    // 1. Standard OpenRouter message.images array
    for (const img of msg?.images ?? []) {
      const url = extractImageUrlFromChatPart(img);
      if (url) {
        const buffer = await decodeDataUriOrDownload(url, "OpenRouter");
        return { buffer, model };
      }
    }

    // 2. Multimodal message.content array
    if (Array.isArray(msg?.content)) {
      for (const part of msg.content) {
        const url = extractImageUrlFromChatPart(part);
        if (url) {
          const buffer = await decodeDataUriOrDownload(url, "OpenRouter");
          return { buffer, model };
        }
      }
    }

    // 3. Inline data URI inside markdown text response
    if (typeof msg?.content === "string") {
      const inlineMatch = msg.content.match(
        /data:image\/[a-zA-Z0-9+.-]+;base64,[A-Za-z0-9+/=]+/,
      );
      if (inlineMatch?.[0]) {
        const buffer = await decodeDataUriOrDownload(inlineMatch[0], "OpenRouter");
        return { buffer, model };
      }
      if (msg.content.trim()) {
        throw new BadRequestError(msg.content.trim());
      }
    }

    throw new BadRequestError("OpenRouter did not return an edited image");
  }

  public async testConnection(
    config: ImageEditRuntimeConfig,
  ): Promise<TestImageEditProviderResult> {
    const baseUrl = normalizeBaseUrl(config.baseUrl, this.protocol);
    return testModelsCatalog({
      url: `${baseUrl}/models`,
      headers: buildBearerHeaders(config.apiKey, false),
      configuredModel: config.model,
      label: "OpenRouter API",
      extractIds: extractOpenAiModelIds,
    });
  }
}
