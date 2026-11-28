import { PromptEditProviderId, PromptEditProviderInfo } from "@repo/contracts";
import { CONFIG } from "../../../common/config/index.js";
import {
  BadRequestError,
  ServiceUnavailableError,
} from "../../../common/errors/index.js";

export interface PromptEditImageParams {
  imageBuffer: Buffer;
  mimeType: string;
  prompt: string;
}

export interface PromptEditImageOutput {
  buffer: Buffer;
  model: string;
}

export interface PromptEditProvider {
  readonly id: PromptEditProviderId;
  readonly label: string;
  isConfigured(): boolean;
  getModel(): string;
  editImage(params: PromptEditImageParams): Promise<PromptEditImageOutput>;
}

interface GeminiInlineDataPart {
  inlineData?: {
    mimeType?: string;
    data?: string;
  };
  text?: string;
}

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    finishReason?: string;
    content?: {
      parts?: GeminiInlineDataPart[];
    };
  }>;
  promptFeedback?: {
    blockReason?: string;
  };
  error?: {
    message?: string;
  };
}

class GeminiPromptEditProvider implements PromptEditProvider {
  public readonly id = PromptEditProviderId.GEMINI;
  public readonly label = "Gemini";

  public isConfigured(): boolean {
    return CONFIG.GEMINI_API_KEY.length > 0;
  }

  public getModel(): string {
    return CONFIG.GEMINI_IMAGE_MODEL;
  }

  public async editImage({
    imageBuffer,
    mimeType,
    prompt,
  }: PromptEditImageParams): Promise<PromptEditImageOutput> {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableError(
        "Gemini API key is not configured (set GEMINI_API_KEY in apps/api/.env)"
      );
    }

    const model = this.getModel();
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;

    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": CONFIG.GEMINI_API_KEY,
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
      if (
        err instanceof Error &&
        (err.name === "TimeoutError" || err.name === "AbortError")
      ) {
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
          : `Gemini API failed with status ${res.status}`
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
          : "Gemini did not return an edited image")
    );
  }
}

interface FalImageOutputItem {
  url?: string;
}

interface FalGenerateResponse {
  images?: FalImageOutputItem[];
  image?: FalImageOutputItem;
  detail?: unknown;
  message?: string;
}

function usesImageUrlsArray(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return lower.endsWith("/edit") || lower.includes("image-edit");
}

class FalPromptEditProvider implements PromptEditProvider {
  public readonly id = PromptEditProviderId.FAL;
  public readonly label = "fal.ai";

  public isConfigured(): boolean {
    return CONFIG.FAL_KEY.length > 0;
  }

  public getModel(): string {
    return CONFIG.FAL_IMAGE_MODEL;
  }

  public async editImage({
    imageBuffer,
    mimeType,
    prompt,
  }: PromptEditImageParams): Promise<PromptEditImageOutput> {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableError(
        "fal.ai API key is not configured (set FAL_KEY in apps/api/.env)"
      );
    }

    const model = this.getModel().replace(/^\/+/, "");
    const endpoint = `https://fal.run/${model}`;
    const dataUri = `data:${mimeType};base64,${imageBuffer.toString("base64")}`;
    const inputPayload = usesImageUrlsArray(model)
      ? { prompt, image_urls: [dataUri] }
      : { prompt, image_url: dataUri };

    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Key ${CONFIG.FAL_KEY}`,
        },
        body: JSON.stringify(inputPayload),
        signal: AbortSignal.timeout(90_000),
      });
    } catch (err) {
      if (
        err instanceof Error &&
        (err.name === "TimeoutError" || err.name === "AbortError")
      ) {
        throw new ServiceUnavailableError("fal.ai image edit request timed out");
      }
      throw new ServiceUnavailableError("Failed to reach fal.ai API");
    }

    const payload = (await res
      .json()
      .catch(() => null)) as FalGenerateResponse | null;

    if (!res.ok) {
      const errDetail =
        typeof payload?.detail === "string"
          ? payload.detail
          : typeof payload?.message === "string"
            ? payload.message
            : "";
      throw new BadRequestError(
        errDetail
          ? `fal.ai API error (${res.status}): ${errDetail}`
          : `fal.ai API failed with status ${res.status}`
      );
    }

    const outputUrl = payload?.images?.[0]?.url ?? payload?.image?.url;
    if (!outputUrl) {
      throw new BadRequestError("fal.ai did not return an edited image URL");
    }

    let imgRes: Response;
    try {
      imgRes = await fetch(outputUrl, { signal: AbortSignal.timeout(30_000) });
    } catch {
      throw new ServiceUnavailableError("Failed to download edited image from fal.ai");
    }

    if (!imgRes.ok) {
      throw new BadRequestError(
        `Failed to fetch edited image from fal.ai (${imgRes.status})`
      );
    }

    const buffer = Buffer.from(await imgRes.arrayBuffer());
    if (buffer.byteLength === 0) {
      throw new BadRequestError("fal.ai returned an empty edited image");
    }

    return { buffer, model };
  }
}

const PROVIDERS: PromptEditProvider[] = [
  new GeminiPromptEditProvider(),
  new FalPromptEditProvider(),
];

const PROVIDER_MAP = new Map<PromptEditProviderId, PromptEditProvider>(
  PROVIDERS.map((provider) => [provider.id, provider])
);

export function listPromptEditProviders(): PromptEditProviderInfo[] {
  return PROVIDERS.map((provider) => ({
    id: provider.id,
    label: provider.label,
    model: provider.getModel(),
    configured: provider.isConfigured(),
  }));
}

export function resolvePromptEditProvider(
  requestedId?: PromptEditProviderId
): PromptEditProvider {
  if (requestedId) {
    const provider = PROVIDER_MAP.get(requestedId);
    if (!provider) {
      throw new BadRequestError(`Unsupported prompt edit provider: ${requestedId}`);
    }
    if (!provider.isConfigured()) {
      throw new ServiceUnavailableError(
        `${provider.label} provider is not configured on the server`
      );
    }
    return provider;
  }

  const configured = PROVIDERS.find((provider) => provider.isConfigured());
  if (!configured) {
    throw new ServiceUnavailableError(
      "No external prompt edit provider is configured (set GEMINI_API_KEY in apps/api/.env)"
    );
  }
  return configured;
}
