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

interface OpenAiImagesEditResponse {
  data?: Array<{
    b64_json?: string;
    url?: string;
  }>;
  error?: { message?: string };
}

export class OpenAiImagesEditAdapter implements ImageEditProtocolAdapter {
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
