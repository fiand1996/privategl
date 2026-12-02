import crypto from "node:crypto";
import { asc, desc, eq } from "drizzle-orm";
import {
  CreateImageEditProviderInput,
  ImageEditProviderConfig,
  ImageEditProviderPreset,
  ImageEditProviderProtocol,
  PromptEditProviderInfo,
  TestImageEditProviderInput,
  TestImageEditProviderResult,
  UpdateImageEditProviderInput,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import {
  BadRequestError,
  NotFoundError,
  ServiceUnavailableError,
} from "../../../common/errors/index.js";
import { buildModelCheckTestResult } from "../../../common/utils/model-check.helper.js";
import { decryptSecret, encryptSecret } from "../../../common/utils/secret.helper.js";
import {
  imageEditProviders,
  type ImageEditProviderDbRecord,
} from "../schema/photo.schema.js";

export interface PromptEditImageParams {
  imageBuffer: Buffer;
  mimeType: string;
  prompt: string;
}

export interface PromptEditImageOutput {
  buffer: Buffer;
  model: string;
}

export interface ImageEditRuntimeConfig {
  protocol: ImageEditProviderProtocol;
  baseUrl: string;
  model: string;
  apiKey: string | null;
}

interface ImageEditProtocolAdapter {
  readonly protocol: ImageEditProviderProtocol;
  editImage(
    config: ImageEditRuntimeConfig,
    params: PromptEditImageParams,
  ): Promise<PromptEditImageOutput>;
  testConnection(
    config: ImageEditRuntimeConfig,
  ): Promise<TestImageEditProviderResult>;
}

const DEFAULT_BASE_URLS: Record<ImageEditProviderProtocol, string> = {
  [ImageEditProviderProtocol.GEMINI]:
    "https://generativelanguage.googleapis.com/v1beta",
  [ImageEditProviderProtocol.FAL]: "https://fal.run",
  [ImageEditProviderProtocol.OPENAI_IMAGES]: "https://api.openai.com/v1",
  [ImageEditProviderProtocol.OPENROUTER_IMAGE]: "https://openrouter.ai/api/v1",
};

function normalizeBaseUrl(rawUrl: string | undefined, protocol: ImageEditProviderProtocol): string {
  const candidate = rawUrl?.trim() || DEFAULT_BASE_URLS[protocol];
  return candidate.replace(/\/+$/, "");
}

function isTimeoutError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === "TimeoutError" || err.name === "AbortError")
  );
}

async function extractErrorText(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  if (!text) return `HTTP ${res.status}`;
  try {
    const parsed = JSON.parse(text) as {
      error?: { message?: string } | string;
      detail?: unknown;
      message?: string;
    };
    if (typeof parsed.error === "string" && parsed.error.trim()) {
      return parsed.error.trim();
    }
    if (
      typeof parsed.error === "object" &&
      parsed.error !== null &&
      typeof parsed.error.message === "string" &&
      parsed.error.message.trim()
    ) {
      return parsed.error.message.trim();
    }
    if (typeof parsed.detail === "string" && parsed.detail.trim()) {
      return parsed.detail.trim();
    }
    if (typeof parsed.message === "string" && parsed.message.trim()) {
      return parsed.message.trim();
    }
  } catch {
    // non-JSON body
  }
  return text.slice(0, 300);
}

async function decodeDataUriOrDownload(
  urlOrDataUri: string,
  providerLabel: string,
): Promise<Buffer> {
  const trimmed = urlOrDataUri.trim();
  const dataMatch = trimmed.match(/^data:image\/[^;]+;base64,(.+)$/i);
  if (dataMatch?.[1]) {
    const buffer = Buffer.from(dataMatch[1], "base64");
    if (buffer.byteLength === 0) {
      throw new BadRequestError(`${providerLabel} returned an empty edited image`);
    }
    return buffer;
  }

  let imgRes: Response;
  try {
    imgRes = await fetch(trimmed, { signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new ServiceUnavailableError(
      `Failed to download edited image from ${providerLabel}`,
    );
  }

  if (!imgRes.ok) {
    throw new BadRequestError(
      `Failed to fetch edited image from ${providerLabel} (${imgRes.status})`,
    );
  }

  const buffer = Buffer.from(await imgRes.arrayBuffer());
  if (buffer.byteLength === 0) {
    throw new BadRequestError(`${providerLabel} returned an empty edited image`);
  }
  return buffer;
}

async function testModelsCatalog(params: {
  url: string;
  headers: Record<string, string>;
  configuredModel: string;
  label: string;
  extractIds: (json: unknown) => string[];
}): Promise<TestImageEditProviderResult> {
  const start = Date.now();
  try {
    const res = await fetch(params.url, {
      method: "GET",
      headers: params.headers,
      signal: AbortSignal.timeout(12_000),
    });
    const latencyMs = Date.now() - start;

    if (!res.ok) {
      const msg = await extractErrorText(res);
      return {
        reachable: false,
        latencyMs,
        message: `${params.label} returned error: ${msg}`,
      };
    }

    const json = (await res.json().catch(() => null)) as unknown;
    const allModels = json ? params.extractIds(json) : [];
    return buildModelCheckTestResult(params.configuredModel, allModels, latencyMs);
  } catch (err) {
    return {
      reachable: false,
      latencyMs: Date.now() - start,
      message: err instanceof Error ? err.message : "Connection failed",
    };
  }
}

function buildBearerHeaders(
  apiKey: string | null,
  includeJsonContentType = false,
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJsonContentType) {
    headers["Content-Type"] = "application/json";
  }
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

function extractOpenAiModelIds(json: unknown): string[] {
  const record = json as {
    data?: Array<{ id?: string }>;
    models?: Array<{ id?: string; name?: string }>;
  };
  return [
    ...(record.data
      ?.map((m) => m.id)
      .filter((id): id is string => Boolean(id)) ?? []),
    ...(record.models
      ?.map((m) => m.id || m.name)
      .filter((id): id is string => Boolean(id)) ?? []),
  ];
}

// ==========================================
// 1. Google Gemini Native Image Edit
// ==========================================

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

class GeminiImageEditAdapter implements ImageEditProtocolAdapter {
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

// ==========================================
// 2. fal.ai
// ==========================================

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

class FalImageEditAdapter implements ImageEditProtocolAdapter {
  public readonly protocol = ImageEditProviderProtocol.FAL;

  public async editImage(
    config: ImageEditRuntimeConfig,
    { imageBuffer, mimeType, prompt }: PromptEditImageParams,
  ): Promise<PromptEditImageOutput> {
    if (!config.apiKey) {
      throw new ServiceUnavailableError("fal.ai API key is required");
    }

    const baseUrl = normalizeBaseUrl(config.baseUrl, this.protocol);
    const model = config.model.trim().replace(/^\/+/, "");
    const endpoint = `${baseUrl}/${model}`;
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
          Authorization: `Key ${config.apiKey}`,
        },
        body: JSON.stringify(inputPayload),
        signal: AbortSignal.timeout(90_000),
      });
    } catch (err) {
      if (isTimeoutError(err)) {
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
          : `fal.ai API failed with status ${res.status}`,
      );
    }

    const outputUrl = payload?.images?.[0]?.url ?? payload?.image?.url;
    if (!outputUrl) {
      throw new BadRequestError("fal.ai did not return an edited image URL");
    }

    const buffer = await decodeDataUriOrDownload(outputUrl, "fal.ai");
    return { buffer, model };
  }

  public async testConnection(
    config: ImageEditRuntimeConfig,
  ): Promise<TestImageEditProviderResult> {
    if (!config.apiKey) {
      return {
        reachable: false,
        latencyMs: 0,
        message: "fal.ai API key is required",
      };
    }

    const baseUrl = normalizeBaseUrl(config.baseUrl, this.protocol);
    const model = config.model.trim().replace(/^\/+/, "");
    if (!model) {
      return {
        reachable: false,
        latencyMs: 0,
        message: "Model endpoint slug is required for fal.ai",
      };
    }

    const start = Date.now();
    try {
      const res = await fetch(`${baseUrl}/${model}`, {
        method: "GET",
        headers: { Authorization: `Key ${config.apiKey}` },
        signal: AbortSignal.timeout(12_000),
      });
      const latencyMs = Date.now() - start;

      if (res.status === 401 || res.status === 403) {
        return {
          reachable: false,
          latencyMs,
          message: "Invalid fal.ai API key or access denied",
        };
      }

      if (res.status === 404) {
        return {
          reachable: true,
          modelValid: false,
          checkedModel: model,
          latencyMs,
          message: `Endpoint reachable, but fal.ai model "${model}" was not found`,
        };
      }

      return {
        reachable: true,
        modelValid: true,
        checkedModel: model,
        latencyMs,
        message: `Connection succeeded — fal.ai endpoint "${model}" is reachable`,
      };
    } catch (err) {
      return {
        reachable: false,
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : "Connection failed",
      };
    }
  }
}

// ==========================================
// 3. OpenAI Images (/images/edits)
// ==========================================

interface OpenAiImagesEditResponse {
  data?: Array<{
    b64_json?: string;
    url?: string;
  }>;
  error?: { message?: string };
}

class OpenAiImagesEditAdapter implements ImageEditProtocolAdapter {
  public readonly protocol = ImageEditProviderProtocol.OPENAI_IMAGES;

  public async editImage(
    config: ImageEditRuntimeConfig,
    { imageBuffer, mimeType, prompt }: PromptEditImageParams,
  ): Promise<PromptEditImageOutput> {
    const baseUrl = normalizeBaseUrl(config.baseUrl, this.protocol);
    const model = config.model.trim();
    const endpoint = `${baseUrl}/images/edits`;

    const ext = mimeType === "image/png" ? "png" : "jpg";
    const form = new FormData();
    form.append("model", model);
    form.append(
      "image",
      new Blob([new Uint8Array(imageBuffer)], { type: mimeType }),
      `image.${ext}`,
    );
    form.append("prompt", prompt);

    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers: buildBearerHeaders(config.apiKey, false),
        body: form,
        signal: AbortSignal.timeout(90_000),
      });
    } catch (err) {
      if (isTimeoutError(err)) {
        throw new ServiceUnavailableError("OpenAI Images edit request timed out");
      }
      throw new ServiceUnavailableError(`Failed to reach OpenAI Images API at ${baseUrl}`);
    }

    const payload = (await res
      .json()
      .catch(() => null)) as OpenAiImagesEditResponse | null;

    if (!res.ok) {
      const apiMsg = payload?.error?.message?.trim();
      throw new BadRequestError(
        apiMsg
          ? `Images API error (${res.status}): ${apiMsg}`
          : `Images API failed with status ${res.status}`,
      );
    }

    const first = payload?.data?.[0];
    if (first?.b64_json) {
      const buffer = Buffer.from(first.b64_json, "base64");
      if (buffer.byteLength > 0) {
        return { buffer, model };
      }
    }
    if (first?.url) {
      const buffer = await decodeDataUriOrDownload(first.url, "OpenAI Images");
      return { buffer, model };
    }

    throw new BadRequestError("Images API did not return an edited image");
  }

  public async testConnection(
    config: ImageEditRuntimeConfig,
  ): Promise<TestImageEditProviderResult> {
    const baseUrl = normalizeBaseUrl(config.baseUrl, this.protocol);
    return testModelsCatalog({
      url: `${baseUrl}/models`,
      headers: buildBearerHeaders(config.apiKey, false),
      configuredModel: config.model,
      label: "Images API",
      extractIds: extractOpenAiModelIds,
    });
  }
}

// ==========================================
// 4. OpenRouter / OpenAI Chat Multimodal Image Edit
// ==========================================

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

class OpenRouterImageEditAdapter implements ImageEditProtocolAdapter {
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

const ADAPTER_MAP = new Map<ImageEditProviderProtocol, ImageEditProtocolAdapter>([
  [ImageEditProviderProtocol.GEMINI, new GeminiImageEditAdapter()],
  [ImageEditProviderProtocol.FAL, new FalImageEditAdapter()],
  [ImageEditProviderProtocol.OPENAI_IMAGES, new OpenAiImagesEditAdapter()],
  [ImageEditProviderProtocol.OPENROUTER_IMAGE, new OpenRouterImageEditAdapter()],
]);

function getAdapter(protocol: ImageEditProviderProtocol): ImageEditProtocolAdapter {
  const adapter = ADAPTER_MAP.get(protocol);
  if (!adapter) {
    throw new BadRequestError(`Unsupported image edit protocol: ${protocol}`);
  }
  return adapter;
}

function isRowConfigured(row: ImageEditProviderDbRecord): boolean {
  if (row.apiKeyEncrypted) return true;
  if (
    row.protocol === ImageEditProviderProtocol.OPENAI_IMAGES &&
    (row.preset === ImageEditProviderPreset.CUSTOM ||
      !row.baseUrl.toLowerCase().includes("api.openai.com"))
  ) {
    return true;
  }
  return false;
}

// ==========================================
// DB-Backed Image Edit Provider Registry Service
// ==========================================

export class ImageEditProviderService {
  public static formatProvider(
    row: ImageEditProviderDbRecord,
  ): ImageEditProviderConfig {
    return {
      id: row.id,
      name: row.name,
      preset: row.preset,
      protocol: row.protocol,
      baseUrl: row.baseUrl,
      model: row.model,
      hasApiKey: Boolean(row.apiKeyEncrypted),
      isEnabled: Boolean(row.isEnabled),
      isDefault: Boolean(row.isDefault),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  public static listProviders(): ImageEditProviderConfig[] {
    const rows = db
      .select()
      .from(imageEditProviders)
      .orderBy(desc(imageEditProviders.isDefault), asc(imageEditProviders.createdAt))
      .all();
    return rows.map((row) => this.formatProvider(row));
  }

  public static listConfiguredPromptProviders(): PromptEditProviderInfo[] {
    const rows = db
      .select()
      .from(imageEditProviders)
      .where(eq(imageEditProviders.isEnabled, true))
      .orderBy(desc(imageEditProviders.isDefault), asc(imageEditProviders.createdAt))
      .all();

    return rows
      .filter((row) => isRowConfigured(row))
      .map((row) => ({
        id: row.id,
        name: row.name,
        label: row.name,
        protocol: row.protocol,
        model: row.model,
        configured: true,
        isDefault: Boolean(row.isDefault),
      }));
  }

  public static createProvider(
    input: CreateImageEditProviderInput,
    createdBy?: string,
  ): ImageEditProviderConfig {
    const now = new Date();
    const id = crypto.randomUUID();
    const hasExistingDefault = Boolean(
      db
        .select({ id: imageEditProviders.id })
        .from(imageEditProviders)
        .where(eq(imageEditProviders.isDefault, true))
        .get(),
    );
    const shouldBeDefault = input.isDefault ?? !hasExistingDefault;

    const inserted = db.transaction((tx) => {
      if (shouldBeDefault) {
        tx.update(imageEditProviders)
          .set({ isDefault: false, updatedAt: now })
          .run();
      }

      return tx
        .insert(imageEditProviders)
        .values({
          id,
          name: input.name.trim(),
          preset: input.preset,
          protocol: input.protocol,
          baseUrl: input.baseUrl.trim().replace(/\/+$/, ""),
          model: input.model.trim(),
          apiKeyEncrypted:
            input.apiKey && input.apiKey.trim().length > 0
              ? encryptSecret(input.apiKey.trim())
              : null,
          isEnabled: input.isEnabled ?? true,
          isDefault: shouldBeDefault,
          createdBy: createdBy ?? null,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
    });

    return this.formatProvider(inserted);
  }

  public static updateProvider(
    id: string,
    input: UpdateImageEditProviderInput,
  ): ImageEditProviderConfig {
    const existing = db
      .select()
      .from(imageEditProviders)
      .where(eq(imageEditProviders.id, id))
      .get();
    if (!existing) {
      throw new NotFoundError("Image edit provider not found");
    }

    const now = new Date();
    let apiKeyEncrypted = existing.apiKeyEncrypted;
    if (input.clearApiKey) {
      apiKeyEncrypted = null;
    } else if (typeof input.apiKey === "string" && input.apiKey.trim().length > 0) {
      apiKeyEncrypted = encryptSecret(input.apiKey.trim());
    }

    const updated = db.transaction((tx) => {
      if (input.isDefault) {
        tx.update(imageEditProviders)
          .set({ isDefault: false, updatedAt: now })
          .run();
      }

      return tx
        .update(imageEditProviders)
        .set({
          name: input.name !== undefined ? input.name.trim() : existing.name,
          preset: input.preset ?? existing.preset,
          protocol: input.protocol ?? existing.protocol,
          baseUrl:
            input.baseUrl !== undefined
              ? input.baseUrl.trim().replace(/\/+$/, "")
              : existing.baseUrl,
          model: input.model !== undefined ? input.model.trim() : existing.model,
          apiKeyEncrypted,
          isEnabled: input.isEnabled ?? existing.isEnabled,
          isDefault: input.isDefault ?? existing.isDefault,
          updatedAt: now,
        })
        .where(eq(imageEditProviders.id, id))
        .returning()
        .get();
    });

    return this.formatProvider(updated);
  }

  public static deleteProvider(id: string): void {
    const existing = db
      .select()
      .from(imageEditProviders)
      .where(eq(imageEditProviders.id, id))
      .get();
    if (!existing) {
      throw new NotFoundError("Image edit provider not found");
    }

    db.transaction((tx) => {
      tx.delete(imageEditProviders)
        .where(eq(imageEditProviders.id, id))
        .run();

      if (existing.isDefault) {
        const replacement = tx
          .select()
          .from(imageEditProviders)
          .where(eq(imageEditProviders.isEnabled, true))
          .orderBy(asc(imageEditProviders.createdAt))
          .get();
        if (replacement) {
          tx.update(imageEditProviders)
            .set({ isDefault: true, updatedAt: new Date() })
            .where(eq(imageEditProviders.id, replacement.id))
            .run();
        }
      }
    });
  }

  public static async testProvider(
    input: TestImageEditProviderInput,
  ): Promise<TestImageEditProviderResult> {
    let existing: ImageEditProviderDbRecord | undefined;
    if (input.providerId) {
      existing = db
        .select()
        .from(imageEditProviders)
        .where(eq(imageEditProviders.id, input.providerId))
        .get();
      if (!existing) {
        throw new NotFoundError("Image edit provider not found");
      }
    }

    const protocol =
      input.protocol ?? existing?.protocol ?? ImageEditProviderProtocol.GEMINI;
    const baseUrl = normalizeBaseUrl(
      input.baseUrl ?? existing?.baseUrl,
      protocol,
    );
    const runtimeConfig: ImageEditRuntimeConfig = {
      protocol,
      baseUrl,
      model: input.model ?? existing?.model ?? "",
      apiKey:
        input.apiKey !== undefined
          ? input.apiKey
          : existing
            ? decryptSecret(existing.apiKeyEncrypted)
            : null,
    };

    const adapter = getAdapter(protocol);
    return adapter.testConnection(runtimeConfig);
  }

  public static async editWithProvider(
    requestedId: string | undefined,
    params: PromptEditImageParams,
  ): Promise<PromptEditImageOutput> {
    let row: ImageEditProviderDbRecord | undefined;
    if (requestedId) {
      row = db
        .select()
        .from(imageEditProviders)
        .where(eq(imageEditProviders.id, requestedId))
        .get();
      if (!row) {
        throw new NotFoundError("Image edit provider not found");
      }
      if (!row.isEnabled) {
        throw new ServiceUnavailableError(
          `${row.name} image edit provider is currently disabled`,
        );
      }
    } else {
      const enabledRows = db
        .select()
        .from(imageEditProviders)
        .where(eq(imageEditProviders.isEnabled, true))
        .orderBy(desc(imageEditProviders.isDefault), asc(imageEditProviders.createdAt))
        .all();
      row = enabledRows.find((candidate) => isRowConfigured(candidate));
    }

    if (!row || !isRowConfigured(row)) {
      throw new ServiceUnavailableError(
        "No AI image edit provider is configured (configure one in Administration → Image Edit AI)",
      );
    }

    const adapter = getAdapter(row.protocol);
    return adapter.editImage(
      {
        protocol: row.protocol,
        baseUrl: row.baseUrl,
        model: row.model,
        apiKey: decryptSecret(row.apiKeyEncrypted),
      },
      params,
    );
  }
}
