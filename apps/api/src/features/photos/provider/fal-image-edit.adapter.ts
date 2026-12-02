import {
  ImageEditProviderProtocol,
  type TestImageEditProviderResult,
} from "@repo/contracts";
import {
  BadRequestError,
  ServiceUnavailableError,
} from "../../../common/errors/index.js";
import {
  decodeDataUriOrDownload,
  isTimeoutError,
  normalizeBaseUrl,
} from "./image-edit-http.helper.js";
import type {
  ImageEditProtocolAdapter,
  ImageEditRuntimeConfig,
  PromptEditImageOutput,
  PromptEditImageParams,
} from "./image-edit-provider.types.js";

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

export class FalImageEditAdapter implements ImageEditProtocolAdapter {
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
