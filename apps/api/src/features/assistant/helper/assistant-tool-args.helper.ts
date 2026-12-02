import {
  AssistantPrivacyPolicy,
  AssistantProposedAction,
  MediaItemRecord,
  MediaQueryInput,
  MediaType,
  SmartAlbumRule,
  SpaceRole,
} from "@repo/contracts";

import type { LlmImageAttachment } from "../provider/assistant-provider.types.js";

export interface AssistantToolExecutionContext {
  spaceId: string;
  spaceRole: SpaceRole;
  allowActionProposals: boolean;
  allowVision?: boolean;
  remainingVisionBudget?: number;
  privacy: AssistantPrivacyPolicy;
}

export interface AssistantToolExecutionOutcome {
  llmResultJson: string;
  summary: string;
  resultCount?: number;
  matchedMedia?: MediaItemRecord[];
  matchedQuery?: MediaQueryInput;
  clearMatchedMedia?: boolean;
  visionImages?: LlmImageAttachment[];
  visionPromptNote?: string;
  proposedAction?: AssistantProposedAction;
}

export function canProposeWriteActions(ctx: AssistantToolExecutionContext): boolean {
  return (
    ctx.allowActionProposals &&
    (ctx.spaceRole === SpaceRole.OWNER || ctx.spaceRole === SpaceRole.EDITOR)
  );
}

export function summarizeMediaForLlm(
  item: MediaItemRecord,
  privacy: AssistantPrivacyPolicy
): Record<string, unknown> {
  if (!privacy.allowMetadataContext) {
    return {
      id: item.id,
      mediaType: item.mediaType,
      takenAt: item.takenAt,
    };
  }

  return {
    id: item.id,
    filename: item.filename,
    mediaType: item.mediaType,
    takenAt: item.takenAt,
    title: item.title,
    description: item.description,
    isFavorite: item.isFavorite,
    rating: item.rating,
    camera: [item.cameraMake, item.cameraModel].filter(Boolean).join(" ") || null,
    lensModel: item.lensModel,
    focalLength: item.focalLength,
    aperture: item.aperture,
    iso: item.iso,
    location:
      [item.locationCity, item.locationState, item.locationCountry]
        .filter(Boolean)
        .join(", ") || null,
    tags: item.tags?.map((t) => t.name) ?? [],
    people: item.faces?.map((f) => f.personName).filter(Boolean) ?? [],
    ...(privacy.allowOcrContext && item.ocrText
      ? { ocrText: item.ocrText.slice(0, 600) }
      : {}),
  };
}

export function parseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function asOptionalString(val: unknown): string | undefined {
  return typeof val === "string" && val.trim().length > 0
    ? val.trim()
    : undefined;
}

export function asOptionalNumber(val: unknown): number | undefined {
  return typeof val === "number" && Number.isFinite(val) ? val : undefined;
}

export function asOptionalBoolean(val: unknown): boolean | undefined {
  return typeof val === "boolean" ? val : undefined;
}

export function asStringArray(val: unknown): string[] {
  return Array.isArray(val)
    ? val.filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    : [];
}

function parseFlatSmartQuery(raw: unknown): SmartAlbumRule | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const obj = raw as Record<string, unknown>;
  const rule: SmartAlbumRule = {};

  const search = asOptionalString(obj.search);
  if (search) rule.search = search;
  const searchType = asOptionalString(obj.searchType);
  if (
    searchType === "context" ||
    searchType === "filename" ||
    searchType === "description" ||
    searchType === "path" ||
    searchType === "semantic"
  ) {
    rule.searchType = searchType;
  }
  const favoriteOnly = asOptionalBoolean(obj.favoriteOnly);
  if (favoriteOnly !== undefined) rule.favoriteOnly = favoriteOnly;
  const hasOcr = asOptionalBoolean(obj.hasOcr);
  if (hasOcr !== undefined) rule.hasOcr = hasOcr;
  const minRating = asOptionalNumber(obj.minRating);
  if (minRating !== undefined) rule.minRating = minRating;
  const mediaType = asOptionalString(obj.mediaType);
  if (mediaType === MediaType.PHOTO || mediaType === MediaType.VIDEO) {
    rule.mediaType = mediaType;
  }
  const personIds = asStringArray(obj.personIds);
  if (personIds.length > 0) rule.personIds = personIds;
  const tagIds = asStringArray(obj.tagIds);
  if (tagIds.length > 0) rule.tagIds = tagIds;
  const cameraMake = asOptionalString(obj.cameraMake);
  if (cameraMake) rule.cameraMake = cameraMake;
  const cameraModel = asOptionalString(obj.cameraModel);
  if (cameraModel) rule.cameraModel = cameraModel;
  const lensModel = asOptionalString(obj.lensModel);
  if (lensModel) rule.lensModel = lensModel;
  const locationCountry = asOptionalString(obj.locationCountry);
  if (locationCountry) rule.locationCountry = locationCountry;
  const locationState = asOptionalString(obj.locationState);
  if (locationState) rule.locationState = locationState;
  const locationCity = asOptionalString(obj.locationCity);
  if (locationCity) rule.locationCity = locationCity;
  const dateFrom = asOptionalString(obj.dateFrom);
  if (dateFrom) rule.dateFrom = dateFrom;
  const dateTo = asOptionalString(obj.dateTo);
  if (dateTo) rule.dateTo = dateTo;
  const includeArchived = asOptionalBoolean(obj.includeArchived);
  if (includeArchived !== undefined) rule.includeArchived = includeArchived;

  return Object.keys(rule).length > 0 ? rule : undefined;
}

export function parseSmartQuery(raw: unknown): SmartAlbumRule | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const obj = raw as Record<string, unknown>;
  const rule = parseFlatSmartQuery(obj) ?? {};

  if (Array.isArray(obj.anyOf)) {
    const branches = obj.anyOf
      .slice(0, 10)
      .map((item) => parseFlatSmartQuery(item))
      .filter((b): b is SmartAlbumRule => Boolean(b));
    if (branches.length > 0) {
      rule.anyOf = branches;
    }
  }

  return Object.keys(rule).length > 0 ? rule : undefined;
}
