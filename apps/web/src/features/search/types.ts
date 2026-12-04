import {
  MEDIA_SEARCH_TYPES,
  MediaSearchType,
  MediaTimelineView,
  MediaType,
} from "@repo/contracts";
import {
  AlignLeft,
  FileText,
  FolderTree,
  ScanSearch,
  Sparkles,
} from "lucide-react";
import type React from "react";

export type SearchTypeMode = MediaSearchType;
export type DatePreset =
  "all" | "this-year" | "last-year" | "last-30-days" | "custom";
export type MediaFilterMode = "all" | MediaType.PHOTO | MediaType.VIDEO;
export type FilterPopoverKey =
  "type" | "place" | "people" | "date" | "media" | "advanced";

export interface SimilarRegionCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SearchFilterState {
  query: string;
  searchType: SearchTypeMode;
  similarToId: string;
  similarToName: string;
  similarRegion: SimilarRegionCrop | null;
  personIds: string[];
  datePreset: DatePreset;
  customFrom: string;
  customTo: string;
  mediaMode: MediaFilterMode;
  cameraMake: string;
  cameraModel: string;
  lensModel: string;
  locationCountry: string;
  locationState: string;
  locationCity: string;
  favoriteOnly: boolean;
  hasOcr: boolean;
  libraryScope: MediaTimelineView;
}

export const DEFAULT_SEARCH_FILTERS: SearchFilterState = {
  query: "",
  searchType: MediaSearchType.CONTEXT,
  similarToId: "",
  similarToName: "",
  similarRegion: null,
  personIds: [],
  datePreset: "all",
  customFrom: "",
  customTo: "",
  mediaMode: "all",
  cameraMake: "",
  cameraModel: "",
  lensModel: "",
  locationCountry: "",
  locationState: "",
  locationCity: "",
  favoriteOnly: false,
  hasOcr: false,
  libraryScope: MediaTimelineView.LIBRARY,
};

export const SEARCH_TYPE_OPTIONS: {
  id: SearchTypeMode;
  label: string;
  hint: string;
  placeholder: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: MediaSearchType.CONTEXT,
    label: "Context",
    hint: "Title, caption, OCR text, filename, place, camera, tags & people",
    placeholder:
      "Search photos, text in images, places, cameras, tags, people...",
    icon: Sparkles,
  },
  {
    id: MediaSearchType.FILENAME,
    label: "File Name",
    hint: "Match exact or partial file name",
    placeholder: "Search by file name (e.g., IMG_2048, DSC_01)...",
    icon: FileText,
  },
  {
    id: MediaSearchType.DESCRIPTION,
    label: "Description",
    hint: "Match custom title & description notes",
    placeholder: "Search by photo title or description...",
    icon: AlignLeft,
  },
  {
    id: MediaSearchType.PATH,
    label: "Full Path",
    hint: "Match directory path or folder name",
    placeholder: "Search by folder name or disk path...",
    icon: FolderTree,
  },
  {
    id: MediaSearchType.SEMANTIC,
    label: "Visual / ML",
    hint: "Search visuals by natural language",
    placeholder:
      "Describe a scene, meme, or object (e.g., cat sleeping, sunset beach)...",
    icon: ScanSearch,
  },
];

function toLocalDateStr(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function resolveDateRange(
  preset: DatePreset,
  customFrom: string,
  customTo: string,
): { dateFrom?: string; dateTo?: string } {
  const now = new Date();
  const year = now.getFullYear();

  if (preset === "this-year") {
    return {
      dateFrom: `${year}-01-01`,
      dateTo: toLocalDateStr(now),
    };
  }
  if (preset === "last-year") {
    return {
      dateFrom: `${year - 1}-01-01`,
      dateTo: `${year - 1}-12-31`,
    };
  }
  if (preset === "last-30-days") {
    const start = new Date(now);
    start.setDate(now.getDate() - 30);
    return {
      dateFrom: toLocalDateStr(start),
      dateTo: toLocalDateStr(now),
    };
  }
  if (preset === "custom") {
    return {
      dateFrom: customFrom.trim() || undefined,
      dateTo: customTo.trim() || undefined,
    };
  }
  return {};
}

export function parseSearchQueryParams(
  searchParams: URLSearchParams,
): SearchFilterState {
  const query = searchParams.get("q") || searchParams.get("search") || "";
  const typeParam = searchParams.get("type");
  const searchType: SearchTypeMode =
    typeParam && (MEDIA_SEARCH_TYPES as readonly string[]).includes(typeParam)
      ? (typeParam as MediaSearchType)
      : MediaSearchType.CONTEXT;
  const similarToId = searchParams.get("similarTo") || "";
  const similarToName = searchParams.get("similarName") || "";
  let similarRegion: SimilarRegionCrop | null = null;
  const rawRegion = searchParams.get("region");
  if (rawRegion && similarToId) {
    const parts = rawRegion.split(",").map(Number);
    if (
      parts.length === 4 &&
      parts.every((n) => Number.isFinite(n)) &&
      parts[0]! >= 0 &&
      parts[0]! <= 1 &&
      parts[1]! >= 0 &&
      parts[1]! <= 1 &&
      parts[2]! > 0 &&
      parts[2]! <= 1 &&
      parts[3]! > 0 &&
      parts[3]! <= 1
    ) {
      similarRegion = {
        x: parts[0]!,
        y: parts[1]!,
        width: parts[2]!,
        height: parts[3]!,
      };
    }
  }
  const personIds = (searchParams.get("people") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const dateParam = searchParams.get("date");
  const datePreset: DatePreset =
    dateParam === "this-year" ||
    dateParam === "last-year" ||
    dateParam === "last-30-days" ||
    dateParam === "custom"
      ? dateParam
      : "all";
  const mediaParam = searchParams.get("media");
  const mediaMode: MediaFilterMode =
    mediaParam === MediaType.PHOTO || mediaParam === MediaType.VIDEO
      ? mediaParam
      : "all";
  const scopeParam = searchParams.get("scope");
  const libraryScope: MediaTimelineView =
    scopeParam === MediaTimelineView.ARCHIVE
      ? MediaTimelineView.ARCHIVE
      : scopeParam === MediaTimelineView.TRASH
        ? MediaTimelineView.TRASH
        : MediaTimelineView.LIBRARY;

  return {
    query,
    searchType,
    similarToId,
    similarToName,
    similarRegion,
    personIds,
    datePreset,
    customFrom: searchParams.get("from") || "",
    customTo: searchParams.get("to") || "",
    mediaMode,
    cameraMake: searchParams.get("make") || "",
    cameraModel: searchParams.get("model") || "",
    lensModel: searchParams.get("lens") || "",
    locationCountry: searchParams.get("country") || "",
    locationState: searchParams.get("state") || "",
    locationCity: searchParams.get("city") || "",
    favoriteOnly: searchParams.get("fav") === "1",
    hasOcr: searchParams.get("ocr") === "1",
    libraryScope,
  };
}

export function buildSearchQueryParams(
  filters: SearchFilterState,
): URLSearchParams {
  const next = new URLSearchParams();
  if (filters.query.trim()) next.set("q", filters.query.trim());
  if (filters.searchType !== MediaSearchType.CONTEXT) {
    next.set("type", filters.searchType);
  }
  if (filters.similarToId) {
    next.set("similarTo", filters.similarToId);
    if (filters.similarToName) next.set("similarName", filters.similarToName);
    if (filters.similarRegion) {
      const r = filters.similarRegion;
      next.set(
        "region",
        `${r.x.toFixed(4)},${r.y.toFixed(4)},${r.width.toFixed(4)},${r.height.toFixed(4)}`,
      );
    }
  }
  if (filters.personIds.length > 0)
    next.set("people", filters.personIds.join(","));
  if (filters.datePreset !== "all") next.set("date", filters.datePreset);
  if (filters.datePreset === "custom" && filters.customFrom) {
    next.set("from", filters.customFrom);
  }
  if (filters.datePreset === "custom" && filters.customTo) {
    next.set("to", filters.customTo);
  }
  if (filters.mediaMode !== "all") next.set("media", filters.mediaMode);
  if (filters.cameraMake) next.set("make", filters.cameraMake);
  if (filters.cameraModel) next.set("model", filters.cameraModel);
  if (filters.lensModel) next.set("lens", filters.lensModel);
  if (filters.locationCountry) next.set("country", filters.locationCountry);
  if (filters.locationState) next.set("state", filters.locationState);
  if (filters.locationCity) next.set("city", filters.locationCity);
  if (filters.favoriteOnly) next.set("fav", "1");
  if (filters.hasOcr) next.set("ocr", "1");
  if (filters.libraryScope !== MediaTimelineView.LIBRARY) {
    next.set("scope", filters.libraryScope);
  }
  return next;
}

export function countAdvancedFilters(filters: SearchFilterState): number {
  let count = 0;
  if (filters.cameraMake) count++;
  if (filters.cameraModel) count++;
  if (filters.lensModel) count++;
  if (filters.favoriteOnly) count++;
  if (filters.hasOcr) count++;
  if (filters.libraryScope !== MediaTimelineView.LIBRARY) count++;
  return count;
}

export function hasAnySearchCriteria(filters: SearchFilterState): boolean {
  const hasText = filters.query.trim().length > 0;
  const hasSimilar = Boolean(filters.similarToId);
  const hasPeople = filters.personIds.length > 0;
  const hasDate =
    filters.datePreset !== "all" &&
    (filters.datePreset !== "custom" ||
      Boolean(filters.customFrom) ||
      Boolean(filters.customTo));
  const hasMedia = filters.mediaMode !== "all";
  const hasPlace = Boolean(
    filters.locationCountry || filters.locationState || filters.locationCity,
  );
  return (
    hasText ||
    hasSimilar ||
    hasPeople ||
    hasDate ||
    hasMedia ||
    hasPlace ||
    countAdvancedFilters(filters) > 0
  );
}
