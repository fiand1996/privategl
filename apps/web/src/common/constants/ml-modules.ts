import {
  MlReindexModule,
  SpaceMlConfig,
  SpaceMlPreset,
} from "@repo/contracts";

export type SpaceMlModuleConfigKey = keyof Omit<SpaceMlConfig, "preset">;

export interface MlModuleDescriptor {
  module: MlReindexModule;
  configKey: SpaceMlModuleConfigKey;
  label: string;
  description: string;
  photoOnly?: boolean;
}

export const ML_MODULES: readonly MlModuleDescriptor[] = [
  {
    module: MlReindexModule.SEMANTIC,
    configKey: "enableSemanticSearch",
    label: "Semantic Search",
    description:
      "Recompute visual embeddings for natural-language & similar-image search",
  },
  {
    module: MlReindexModule.OCR,
    configKey: "enableOcr",
    label: "OCR Text",
    description:
      "Re-scan images for embedded text in screenshots, receipts & signs",
    photoOnly: true,
  },
  {
    module: MlReindexModule.FACES,
    configKey: "enableFaceDetection",
    label: "Face Recognition",
    description:
      "Re-detect faces on photos while keeping existing People names",
    photoOnly: true,
  },
  {
    module: MlReindexModule.ILLUSTRATION_TAGGER,
    configKey: "enableIllustrationTagger",
    label: "Illustration Tagging",
    description:
      "Re-run WD-Tagger v3 general tags, ratings & character links",
    photoOnly: true,
  },
  {
    module: MlReindexModule.AUTO_TAGS,
    configKey: "enableAutoTags",
    label: "Auto-Tags",
    description:
      "Re-run RAM++ photo tagging for objects, scenes, subjects & styles",
  },
] as const;

export const ML_MODULE_BY_ID = Object.fromEntries(
  ML_MODULES.map((m) => [m.module, m]),
) as Record<MlReindexModule, MlModuleDescriptor>;

export interface SpaceMlPresetOption {
  id: SpaceMlPreset;
  label: string;
  shortLabel: string;
  hint: string;
}

export const SPACE_ML_PRESET_OPTIONS: readonly SpaceMlPresetOption[] = [
  {
    id: SpaceMlPreset.OFF,
    label: "Off (No ML)",
    shortLabel: "Off",
    hint: "Manual & FTS5 search only",
  },
  {
    id: SpaceMlPreset.PHOTOGRAPHY,
    label: "Photography & People",
    shortLabel: "Photography",
    hint: "Semantic Search + Face Recognition + Auto-Tags",
  },
  {
    id: SpaceMlPreset.DOCUMENTS,
    label: "Documents & Text",
    shortLabel: "Documents",
    hint: "Semantic Search + OCR Text + Auto-Tags",
  },
  {
    id: SpaceMlPreset.ILLUSTRATION,
    label: "Illustration & Art",
    shortLabel: "Illustration",
    hint: "Semantic Search + Illustration Tagging",
  },
  {
    id: SpaceMlPreset.CUSTOM,
    label: "Custom",
    shortLabel: "Custom",
    hint: "Pick individual ML modules manually",
  },
] as const;

export const SPACE_ML_PRESET_BY_ID = Object.fromEntries(
  SPACE_ML_PRESET_OPTIONS.map((opt) => [opt.id, opt]),
) as Record<SpaceMlPreset, SpaceMlPresetOption>;

export function presetToMlConfig(
  preset: SpaceMlPreset,
  prev?: SpaceMlConfig,
): SpaceMlConfig {
  switch (preset) {
    case SpaceMlPreset.PHOTOGRAPHY:
      return {
        preset,
        enableSemanticSearch: true,
        enableOcr: false,
        enableFaceDetection: true,
        enableIllustrationTagger: false,
        enableAutoTags: true,
      };
    case SpaceMlPreset.DOCUMENTS:
      return {
        preset,
        enableSemanticSearch: true,
        enableOcr: true,
        enableFaceDetection: false,
        enableIllustrationTagger: false,
        enableAutoTags: true,
      };
    case SpaceMlPreset.ILLUSTRATION:
      return {
        preset,
        enableSemanticSearch: true,
        enableOcr: false,
        enableFaceDetection: false,
        enableIllustrationTagger: true,
        enableAutoTags: false,
      };
    case SpaceMlPreset.CUSTOM:
      return {
        preset,
        enableSemanticSearch: prev?.enableSemanticSearch ?? true,
        enableOcr: prev?.enableOcr ?? false,
        enableFaceDetection: prev?.enableFaceDetection ?? false,
        enableIllustrationTagger: prev?.enableIllustrationTagger ?? false,
        enableAutoTags: prev?.enableAutoTags ?? false,
      };
    case SpaceMlPreset.OFF:
    default:
      return {
        preset: SpaceMlPreset.OFF,
        enableSemanticSearch: false,
        enableOcr: false,
        enableFaceDetection: false,
        enableIllustrationTagger: false,
        enableAutoTags: false,
      };
  }
}
