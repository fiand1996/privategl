import { ImageEditProviderProtocol } from "@repo/contracts";
import { BadRequestError } from "../../../common/errors/index.js";
import { FalImageEditAdapter } from "./fal-image-edit.adapter.js";
import { GeminiImageEditAdapter } from "./gemini-image-edit.adapter.js";
import type { ImageEditProtocolAdapter } from "./image-edit-provider.types.js";
import { OpenAiImagesEditAdapter } from "./openai-image-edit.adapter.js";
import { OpenRouterImageEditAdapter } from "./openrouter-image-edit.adapter.js";

const ADAPTER_MAP = new Map<ImageEditProviderProtocol, ImageEditProtocolAdapter>([
  [ImageEditProviderProtocol.GEMINI, new GeminiImageEditAdapter()],
  [ImageEditProviderProtocol.FAL, new FalImageEditAdapter()],
  [ImageEditProviderProtocol.OPENAI_IMAGES, new OpenAiImagesEditAdapter()],
  [ImageEditProviderProtocol.OPENROUTER_IMAGE, new OpenRouterImageEditAdapter()],
]);

export function getImageEditAdapter(
  protocol: ImageEditProviderProtocol,
): ImageEditProtocolAdapter {
  const adapter = ADAPTER_MAP.get(protocol);
  if (!adapter) {
    throw new BadRequestError(`Unsupported image edit protocol: ${protocol}`);
  }
  return adapter;
}
