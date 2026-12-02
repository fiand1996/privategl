export interface ProviderModelCheckResult {
  reachable: boolean;
  modelValid?: boolean | null;
  checkedModel?: string;
  latencyMs: number | null;
  detectedModels?: string[];
  message?: string;
}

const MAX_DETECTED_MODELS = 100;

function normalizeModelId(id: string): string {
  return id.trim().replace(/^models\//i, "").toLowerCase();
}

function prioritizeDetectedModels(
  uniqueModels: string[],
  configuredModel: string,
): string[] {
  if (!configuredModel) {
    return uniqueModels.slice(0, MAX_DETECTED_MODELS);
  }

  const tokens = configuredModel
    .toLowerCase()
    .split(/[/\-:_\s]+/)
    .filter((token) => token.length >= 2);

  if (tokens.length === 0) {
    return uniqueModels.slice(0, MAX_DETECTED_MODELS);
  }

  const scored = uniqueModels.map((model, index) => {
    const lower = model.toLowerCase();
    let score = 0;
    for (const token of tokens) {
      if (lower.includes(token)) score++;
    }
    return { model, score, index };
  });

  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.slice(0, MAX_DETECTED_MODELS).map((entry) => entry.model);
}

/**
 * Validates the configured model against the full `/models` catalog returned by a provider
 * and ranks relevant model suggestions before truncating the payload.
 */
export function buildModelCheckTestResult(
  configuredModel: string,
  allRawModels: string[],
  latencyMs: number,
): ProviderModelCheckResult {
  const uniqueModels = Array.from(
    new Set(allRawModels.map((m) => m.trim()).filter(Boolean)),
  );
  const target = configuredModel.trim();
  const detectedModels = prioritizeDetectedModels(uniqueModels, target);

  if (!target) {
    return {
      reachable: true,
      modelValid: null,
      latencyMs,
      detectedModels,
      message:
        uniqueModels.length > 0
          ? `Connection succeeded (${uniqueModels.length} models discovered)`
          : "Connection succeeded",
    };
  }

  if (uniqueModels.length === 0) {
    return {
      reachable: true,
      modelValid: null,
      checkedModel: target,
      latencyMs,
      detectedModels: [],
      message: `Connection succeeded (provider did not return a model list to verify "${target}")`,
    };
  }

  const targetNorm = normalizeModelId(target);
  const matchedModel = uniqueModels.find((candidate) => {
    const candNorm = normalizeModelId(candidate);
    return (
      candNorm === targetNorm ||
      candNorm === `${targetNorm}:latest` ||
      `${candNorm}:latest` === targetNorm
    );
  });

  if (matchedModel) {
    return {
      reachable: true,
      modelValid: true,
      checkedModel: target,
      latencyMs,
      detectedModels,
      message: `Connection succeeded — model "${matchedModel}" is available`,
    };
  }

  return {
    reachable: true,
    modelValid: false,
    checkedModel: target,
    latencyMs,
    detectedModels,
    message: `Endpoint reachable, but model "${target}" was not found in the provider's active model list`,
  };
}
