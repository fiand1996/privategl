import type { PaginationMeta } from "./common.js";
import type {
  AlbumSortBy,
  AlbumType,
  MediaSearchType,
  MediaType,
  SortOrder,
} from "./enums.js";
import type { MediaItemRecord } from "./photos.js";

// ==========================================
// Album DTOs (Directory & Virtual)
// ==========================================

export interface SmartAlbumRule {
  search?: string;
  searchType?: MediaSearchType;
  favoriteOnly?: boolean;
  hasOcr?: boolean;
  minRating?: number;
  mediaType?: MediaType;
  personIds?: string[];
  tagIds?: string[];
  cameraMake?: string;
  cameraModel?: string;
  lensModel?: string;
  locationCountry?: string;
  locationState?: string;
  locationCity?: string;
  dateFrom?: string;
  dateTo?: string;
  includeArchived?: boolean;
  /** Optional list of sub-rules combined with OR semantics (single-level). */
  anyOf?: SmartAlbumRule[];
}

export interface AlbumRecord {
  id: string;
  name: string;
  description: string | null;
  albumType: AlbumType;
  directoryPath: string | null;
  libraryId: string | null;
  coverMediaId: string | null;
  smartQuery: SmartAlbumRule | null;
  coverItem?: MediaItemRecord | null;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateVirtualAlbumInput {
  name: string;
  description?: string;
  coverMediaId?: string;
  mediaIds?: string[];
  smartQuery?: SmartAlbumRule;
}

export interface UpdateVirtualAlbumInput {
  name?: string;
  description?: string | null;
  coverMediaId?: string | null;
  addMediaIds?: string[];
  removeMediaIds?: string[];
  smartQuery?: SmartAlbumRule;
}

export interface QueryAlbumsInput {
  type?: AlbumType;
  page?: number;
  limit?: number;
  search?: string;
  sortBy?: AlbumSortBy;
  sortOrder?: SortOrder;
}

export interface AlbumsListResponse {
  items: AlbumRecord[];
  pagination: PaginationMeta;
  counts: {
    directory: number;
    virtual: number;
    smart: number;
  };
}
