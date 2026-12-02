import type {
  ImageEditProviderProtocol,
  TestImageEditProviderResult,
} from "@repo/contracts";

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

export interface ImageEditProtocolAdapter {
  readonly protocol: ImageEditProviderProtocol;
  editImage(
    config: ImageEditRuntimeConfig,
    params: PromptEditImageParams,
  ): Promise<PromptEditImageOutput>;
  testConnection(
    config: ImageEditRuntimeConfig,
  ): Promise<TestImageEditProviderResult>;
}
