import {
  ImageEditProviderProtocol,
  type TestImageEditProviderResult,
} from "@repo/contracts";
import {
  BadRequestError,
  ServiceUnavailableError,
} from "../../../common/errors/index.js";
import { buildModelCheckTestResult } from "../../../common/utils/model-check.helper.js";

const DEFAULT_BASE_URLS: Record<ImageEditProviderProtocol, string> = {
  [ImageEditProviderProtocol.GEMINI]:
    "https://generativelanguage.googleapis.com/v1beta",
  [ImageEditProviderProtocol.FAL]: "https://fal.run",
  [ImageEditProviderProtocol.OPENAI_IMAGES]: "https://api.openai.com/v1",
  [ImageEditProviderProtocol.OPENROUTER_IMAGE]: "https://openrouter.ai/api/v1",
};

export function normalizeBaseUrl(
  rawUrl: string | undefined,
  protocol: ImageEditProviderProtocol,
): string {
  const candidate = rawUrl?.trim() || DEFAULT_BASE_URLS[protocol];
  return candidate.replace(/\/+$/, "");
}

export function isTimeoutError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === "TimeoutError" || err.name === "AbortError")
  );
}

export async function extractErrorText(res: Response): Promise<string> {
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

export async function decodeDataUriOrDownload(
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

export async function testModelsCatalog(params: {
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

export function buildBearerHeaders(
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

export function extractOpenAiModelIds(json: unknown): string[] {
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
