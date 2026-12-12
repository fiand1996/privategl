import { readFile } from "node:fs/promises";
import type { MlModelsSummary } from "@repo/contracts";
import { CONFIG } from "../../../common/config/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";

const log = createScopedLogger("MlClientService");

export class MlOfflineError extends Error {
  constructor(message = "ML service is offline or unreachable") {
    super(message);
    this.name = "MlOfflineError";
  }
}

export interface MlTextFallbackHealthResult {
  configured: boolean;
  serviceUrl: string | null;
  online: boolean;
  device: string | null;
  model: string | null;
  modelLoaded: boolean;
  dimensions?: number | null;
}

export interface MlHealthResult {
  online: boolean;
  device: string | null;
  gpuName: string | null;
  vramAllocatedMb: number | null;
  vramTotalMb: number | null;
  model: string | null;
  modelLoaded: boolean;
  dimensions?: number | null;
  models: MlModelsSummary | null;
}

export interface MlEmbedImageItemResult {
  path?: string;
  index?: number;
  vector: number[] | null;
  error?: string | null;
}

export interface MlEmbedImageResponse {
  embeddings: MlEmbedImageItemResult[];
  model: string;
  dimensions: number;
}

export interface MlEmbedTextResponse {
  vector: number[];
  model: string;
  dimensions: number;
}

export interface MlEmbedTextBatchResponse {
  vectors: number[][];
  model: string;
  dimensions: number;
  logitScale: number | null;
  logitBias: number | null;
}

export interface MlDetectedFace {
  boundingBox: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  confidence: number;
  embedding: number[];
}

export interface MlDetectFacesItemResult {
  index: number;
  faces: MlDetectedFace[];
  error?: string | null;
}

export interface MlDetectFacesResponse {
  results: MlDetectFacesItemResult[];
  model: string;
}

export interface MlExtractOcrItemResult {
  index: number;
  text: string;
  error?: string | null;
}

export interface MlExtractOcrResponse {
  results: MlExtractOcrItemResult[];
  model: string;
}

export interface MlTagIllustrationCharacterResult {
  name: string;
  confidence: number;
}

export interface MlTagIllustrationItemResult {
  index: number;
  tags: string[];
  characters?: MlTagIllustrationCharacterResult[];
  rating?: string | null;
  error?: string | null;
}

export interface MlTagIllustrationResponse {
  results: MlTagIllustrationItemResult[];
  model: string;
}

export interface MlTagPhotoItemResult {
  index: number;
  tags: string[];
  error?: string | null;
}

export interface MlTagPhotoResponse {
  results: MlTagPhotoItemResult[];
  model: string;
}

export interface MlEditImageResponse {
  imageBase64: string;
  width: number;
  height: number;
  model: string;
  scale?: number;
}

export class MlClientService {
  private static readonly HEALTH_ONLINE_TTL_MS = 10_000;
  private static readonly HEALTH_OFFLINE_TTL_MS = 3_000;
  private static readonly TEXT_CACHE_MAX = 100;
  private static readonly TEXT_CACHE_TTL_MS = 180_000;
  private static textEmbedCache = new Map<
    string,
    { expiresAt: number; value: MlEmbedTextResponse }
  >();
  private static healthCache: { expiresAt: number; value: MlHealthResult } | null = null;
  private static pendingHealth: Promise<MlHealthResult> | null = null;
  private static fallbackHealthCache: {
    expiresAt: number;
    value: MlTextFallbackHealthResult;
  } | null = null;
  private static pendingFallbackHealth: Promise<MlTextFallbackHealthResult> | null = null;
  private static lastObservedModel: string | null = null;

  private static clearTextCache(): void {
    this.textEmbedCache.clear();
  }

  private static trackModelChange(model: string | null | undefined): void {
    if (!model) return;
    if (this.lastObservedModel && this.lastObservedModel !== model) {
      this.textEmbedCache.clear();
    }
    this.lastObservedModel = model;
  }

  private static buildSecretHeaders(secret = CONFIG.ML_SHARED_SECRET): Record<string, string> {
    const headers: Record<string, string> = {};
    if (secret) {
      headers["X-ML-Secret"] = secret;
    }
    return headers;
  }

  private static buildJsonHeaders(secret = CONFIG.ML_SHARED_SECRET): Record<string, string> {
    return {
      "Content-Type": "application/json",
      ...this.buildSecretHeaders(secret),
    };
  }

  private static buildOfflineFallbackHealth(): MlTextFallbackHealthResult {
    const url = CONFIG.ML_TEXT_FALLBACK_URL || null;
    return {
      configured: Boolean(url),
      serviceUrl: url,
      online: false,
      device: null,
      model: null,
      modelLoaded: false,
      dimensions: null,
    };
  }

  public static async fallbackHealth(
    forceRefresh = false
  ): Promise<MlTextFallbackHealthResult> {
    if (!CONFIG.ML_TEXT_FALLBACK_URL) {
      return this.buildOfflineFallbackHealth();
    }

    if (
      !forceRefresh &&
      this.fallbackHealthCache &&
      Date.now() < this.fallbackHealthCache.expiresAt
    ) {
      return this.fallbackHealthCache.value;
    }

    if (!forceRefresh && this.pendingFallbackHealth) {
      return this.pendingFallbackHealth;
    }

    const fetchPromise = (async (): Promise<MlTextFallbackHealthResult> => {
      try {
        const res = await fetch(`${CONFIG.ML_TEXT_FALLBACK_URL}/health`, {
          method: "GET",
          signal: AbortSignal.timeout(2500),
        });
        if (!res.ok) {
          const offline = this.buildOfflineFallbackHealth();
          this.fallbackHealthCache = {
            expiresAt: Date.now() + this.HEALTH_OFFLINE_TTL_MS,
            value: offline,
          };
          return offline;
        }
        const data = (await res.json()) as {
          device?: string | null;
          model?: string | null;
          modelLoaded?: boolean;
          dimensions?: number | null;
        };
        const result: MlTextFallbackHealthResult = {
          configured: true,
          serviceUrl: CONFIG.ML_TEXT_FALLBACK_URL,
          online: true,
          device: data.device ?? "cpu",
          model: data.model ?? null,
          modelLoaded: Boolean(data.modelLoaded),
          dimensions: data.dimensions ?? null,
        };
        this.fallbackHealthCache = {
          expiresAt: Date.now() + this.HEALTH_ONLINE_TTL_MS,
          value: result,
        };
        return result;
      } catch {
        const offline = this.buildOfflineFallbackHealth();
        this.fallbackHealthCache = {
          expiresAt: Date.now() + this.HEALTH_OFFLINE_TTL_MS,
          value: offline,
        };
        return offline;
      }
    })();

    if (!forceRefresh) {
      this.pendingFallbackHealth = fetchPromise;
    }

    try {
      return await fetchPromise;
    } finally {
      if (this.pendingFallbackHealth === fetchPromise) {
        this.pendingFallbackHealth = null;
      }
    }
  }

  private static async readImageBuffers(paths: string[]): Promise<Buffer[]> {
    return Promise.all(
      paths.map(async (filePath) => {
        try {
          return await readFile(filePath);
        } catch {
          return Buffer.alloc(0);
        }
      })
    );
  }

  private static buildOfflineHealth(): MlHealthResult {
    return {
      online: false,
      device: null,
      gpuName: null,
      vramAllocatedMb: null,
      vramTotalMb: null,
      model: null,
      modelLoaded: false,
      models: null,
    };
  }

  public static async health(forceRefresh = false): Promise<MlHealthResult> {
    if (!forceRefresh && this.healthCache && Date.now() < this.healthCache.expiresAt) {
      return this.healthCache.value;
    }

    if (!forceRefresh && this.pendingHealth) {
      return this.pendingHealth;
    }

    const fetchPromise = (async (): Promise<MlHealthResult> => {
      try {
        const res = await fetch(`${CONFIG.ML_SERVICE_URL}/health`, {
          method: "GET",
          signal: AbortSignal.timeout(2500),
        });
        if (!res.ok) {
          const offline = this.buildOfflineHealth();
          this.healthCache = {
            expiresAt: Date.now() + this.HEALTH_OFFLINE_TTL_MS,
            value: offline,
          };
          return offline;
        }
        const data = (await res.json()) as {
          device?: string | null;
          gpuName?: string | null;
          vramAllocatedMb?: number | null;
          vramTotalMb?: number | null;
          model?: string | null;
          modelLoaded?: boolean;
          dimensions?: number | null;
          facesModel?: string | null;
          facesModelLoaded?: boolean;
          facesProvider?: string | null;
          ocrModel?: string | null;
          ocrModelLoaded?: boolean;
          illustrationTaggerModel?: string | null;
          illustrationTaggerModelLoaded?: boolean;
          illustrationTaggerProvider?: string | null;
          photoTaggerModel?: string | null;
          photoTaggerModelLoaded?: boolean;
          photoTaggerProvider?: string | null;
          editModels?: {
            removeBackground?: { repo?: string | null; loaded?: boolean; provider?: string | null };
            upscale?: { repo?: string | null; loaded?: boolean; provider?: string | null };
          };
        };
        this.trackModelChange(data.model ?? null);
        const result: MlHealthResult = {
          online: true,
          device: data.device ?? null,
          gpuName: data.gpuName ?? null,
          vramAllocatedMb: data.vramAllocatedMb ?? null,
          vramTotalMb: data.vramTotalMb ?? null,
          model: data.model ?? null,
          modelLoaded: Boolean(data.modelLoaded),
          dimensions: data.dimensions ?? null,
          models: {
            embedding: {
              name: data.model ?? null,
              loaded: Boolean(data.modelLoaded),
              provider: data.device ? data.device.toUpperCase() : null,
            },
            faces: {
              name: data.facesModel ?? null,
              loaded: Boolean(data.facesModelLoaded),
              provider: data.facesProvider ?? null,
            },
            ocr: {
              name: data.ocrModel ?? null,
              loaded: Boolean(data.ocrModelLoaded),
              provider: null,
            },
            illustrationTagger: {
              name: data.illustrationTaggerModel ?? null,
              loaded: Boolean(data.illustrationTaggerModelLoaded),
              provider: data.illustrationTaggerProvider ?? null,
            },
            photoTagger: {
              name: data.photoTaggerModel ?? null,
              loaded: Boolean(data.photoTaggerModelLoaded),
              provider: data.photoTaggerProvider ?? null,
            },
            removeBackground: {
              name: data.editModels?.removeBackground?.repo ?? null,
              loaded: Boolean(data.editModels?.removeBackground?.loaded),
              provider: data.editModels?.removeBackground?.provider ?? null,
            },
            upscale: {
              name: data.editModels?.upscale?.repo ?? null,
              loaded: Boolean(data.editModels?.upscale?.loaded),
              provider: data.editModels?.upscale?.provider ?? null,
            },
          },
        };
        this.healthCache = {
          expiresAt: Date.now() + this.HEALTH_ONLINE_TTL_MS,
          value: result,
        };
        return result;
      } catch {
        const offline = this.buildOfflineHealth();
        this.healthCache = {
          expiresAt: Date.now() + this.HEALTH_OFFLINE_TTL_MS,
          value: offline,
        };
        return offline;
      }
    })();

    if (!forceRefresh) {
      this.pendingHealth = fetchPromise;
    }

    try {
      return await fetchPromise;
    } finally {
      if (this.pendingHealth === fetchPromise) {
        this.pendingHealth = null;
      }
    }
  }

  private static handleRequestError(action: string, err: unknown): never {
    if (err instanceof Error) {
      if (err.message.startsWith(`ML ${action} failed`)) {
        throw err;
      }
      if (err.name === "TimeoutError" || err.name === "AbortError") {
        throw new Error(`ML ${action} timed out`);
      }
    }
    this.healthCache = null;
    throw new MlOfflineError();
  }

  private static async postMultipartImages<T>(
    endpoint: string,
    action: string,
    buffers: Buffer[],
    timeoutMs: number
  ): Promise<T> {
    const form = new FormData();
    buffers.forEach((buf, idx) => {
      form.append("files", new Blob([new Uint8Array(buf)]), `image-${idx}`);
    });

    try {
      const res = await fetch(`${CONFIG.ML_SERVICE_URL}${endpoint}`, {
        method: "POST",
        headers: this.buildSecretHeaders(),
        body: form,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        throw new Error(`ML ${action} failed (${res.status})`);
      }
      return (await res.json()) as T;
    } catch (err) {
      this.handleRequestError(action, err);
    }
  }

  private static async postImageFiles<T>(
    endpoint: string,
    action: string,
    paths: string[],
    timeoutMs: number
  ): Promise<T> {
    const buffers = await this.readImageBuffers(paths);
    return this.postMultipartImages<T>(endpoint, action, buffers, timeoutMs);
  }

  public static async embedImages(paths: string[]): Promise<MlEmbedImageResponse> {
    return this.postImageFiles<MlEmbedImageResponse>(
      "/embed/images",
      "embedImages",
      paths,
      90_000
    );
  }

  public static async embedImageBuffers(buffers: Buffer[]): Promise<MlEmbedImageResponse> {
    return this.postMultipartImages<MlEmbedImageResponse>(
      "/embed/images",
      "embedImageBuffers",
      buffers,
      60_000
    );
  }

  public static async detectFaces(paths: string[]): Promise<MlDetectFacesResponse> {
    return this.postImageFiles<MlDetectFacesResponse>(
      "/faces/detect",
      "detectFaces",
      paths,
      120_000
    );
  }

  public static async extractOcr(paths: string[]): Promise<MlExtractOcrResponse> {
    return this.postImageFiles<MlExtractOcrResponse>(
      "/ocr/extract",
      "extractOcr",
      paths,
      120_000
    );
  }

  public static async tagIllustration(paths: string[]): Promise<MlTagIllustrationResponse> {
    return this.postImageFiles<MlTagIllustrationResponse>(
      "/illustration/tag",
      "tagIllustration",
      paths,
      120_000
    );
  }

  public static async tagPhoto(paths: string[]): Promise<MlTagPhotoResponse> {
    return this.postImageFiles<MlTagPhotoResponse>(
      "/photo/tag",
      "tagPhoto",
      paths,
      180_000
    );
  }

  private static async postSingleEditMultipart(
    endpoint: string,
    action: string,
    imageBuffer: Buffer,
    timeoutMs: number
  ): Promise<MlEditImageResponse> {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(imageBuffer)]), "image");

    try {
      const res = await fetch(`${CONFIG.ML_SERVICE_URL}${endpoint}`, {
        method: "POST",
        headers: this.buildSecretHeaders(),
        body: form,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        let detail = "";
        try {
          const body = (await res.json()) as { detail?: string };
          if (typeof body.detail === "string" && body.detail.trim()) {
            detail = `: ${body.detail.trim()}`;
          }
        } catch {
          // ignore non-JSON error body
        }
        throw new Error(`ML ${action} failed (${res.status})${detail}`);
      }
      return (await res.json()) as MlEditImageResponse;
    } catch (err) {
      this.handleRequestError(action, err);
    }
  }

  public static async removeBackground(
    imageBuffer: Buffer
  ): Promise<MlEditImageResponse> {
    return this.postSingleEditMultipart(
      "/edit/remove-bg",
      "removeBackground",
      imageBuffer,
      120_000
    );
  }

  public static async upscaleImage(
    imageBuffer: Buffer
  ): Promise<MlEditImageResponse> {
    return this.postSingleEditMultipart(
      "/edit/upscale",
      "upscaleImage",
      imageBuffer,
      120_000
    );
  }

  private static async requestEmbedTextFromEndpoint(
    baseUrl: string,
    secret: string,
    normalized: string,
    timeoutMs: number
  ): Promise<MlEmbedTextResponse> {
    const cacheKey = `${baseUrl}::${normalized}`;
    const now = Date.now();
    const cached = this.textEmbedCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      // Refresh LRU insertion order
      this.textEmbedCache.delete(cacheKey);
      this.textEmbedCache.set(cacheKey, cached);
      return cached.value;
    }
    if (cached) {
      this.textEmbedCache.delete(cacheKey);
    }

    try {
      const res = await fetch(`${baseUrl}/embed/text`, {
        method: "POST",
        headers: this.buildJsonHeaders(secret),
        body: JSON.stringify({ text: normalized }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        throw new Error(`ML embedText failed (${res.status})`);
      }
      const parsed = (await res.json()) as MlEmbedTextResponse;
      this.trackModelChange(parsed.model);
      if (this.textEmbedCache.size >= this.TEXT_CACHE_MAX) {
        const oldestKey = this.textEmbedCache.keys().next().value;
        if (oldestKey) this.textEmbedCache.delete(oldestKey);
      }
      this.textEmbedCache.set(cacheKey, {
        expiresAt: now + this.TEXT_CACHE_TTL_MS,
        value: parsed,
      });
      return parsed;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith("ML embedText failed")) {
        throw err;
      }
      throw new MlOfflineError();
    }
  }

  public static async embedText(
    text: string,
    options?: { preferredModel?: string | null }
  ): Promise<MlEmbedTextResponse> {
    const normalized = text.trim();
    const hasFallback = Boolean(CONFIG.ML_TEXT_FALLBACK_URL);

    // If a text fallback is configured, check cached primary health first so offline GPU
    // hosts incur 0ms timeout penalty before routing to the lightweight text fallback.
    const primaryHealth = hasFallback ? await this.health() : null;

    if (!primaryHealth || primaryHealth.online) {
      try {
        return await this.requestEmbedTextFromEndpoint(
          CONFIG.ML_SERVICE_URL,
          CONFIG.ML_SHARED_SECRET,
          normalized,
          15_000
        );
      } catch (err) {
        if (!hasFallback || !(err instanceof MlOfflineError)) {
          throw err;
        }
        // Primary just went offline mid-request; mark offline cache and try fallback
        this.healthCache = {
          expiresAt: Date.now() + this.HEALTH_OFFLINE_TTL_MS,
          value: this.buildOfflineHealth(),
        };
      }
    }

    const fbHealth = await this.fallbackHealth();
    if (!fbHealth.online) {
      throw new MlOfflineError();
    }

    if (
      options?.preferredModel &&
      fbHealth.model &&
      fbHealth.model !== options.preferredModel
    ) {
      log.warn(
        {
          fallbackModel: fbHealth.model,
          preferredModel: options.preferredModel,
        },
        "Skipped ML text fallback because its model does not match Space embeddings"
      );
      throw new MlOfflineError(
        "ML text fallback model does not match indexed Space embeddings"
      );
    }

    try {
      return await this.requestEmbedTextFromEndpoint(
        CONFIG.ML_TEXT_FALLBACK_URL,
        CONFIG.ML_TEXT_FALLBACK_SECRET,
        normalized,
        30_000
      );
    } catch (err) {
      if (err instanceof MlOfflineError) {
        this.fallbackHealthCache = {
          expiresAt: Date.now() + this.HEALTH_OFFLINE_TTL_MS,
          value: this.buildOfflineFallbackHealth(),
        };
      }
      throw err;
    }
  }

  public static async embedTextBatch(texts: string[]): Promise<MlEmbedTextBatchResponse> {
    try {
      const res = await fetch(`${CONFIG.ML_SERVICE_URL}/embed/text-batch`, {
        method: "POST",
        headers: this.buildJsonHeaders(),
        body: JSON.stringify({ texts }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) {
        throw new Error(`ML embedTextBatch failed (${res.status})`);
      }
      return (await res.json()) as MlEmbedTextBatchResponse;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith("ML embedTextBatch failed")) {
        throw err;
      }
      throw new MlOfflineError();
    }
  }

  public static async unloadVram(): Promise<boolean> {
    this.clearTextCache();
    try {
      const res = await fetch(`${CONFIG.ML_SERVICE_URL}/unload`, {
        method: "POST",
        headers: this.buildSecretHeaders(),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return false;
      const body = (await res.json()) as { unloaded?: boolean };
      return Boolean(body.unloaded);
    } catch {
      return false;
    }
  }
}
