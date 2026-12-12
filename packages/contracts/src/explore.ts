import type {
  MediaTopic,
  MediaType,
  MomentKind,
  NearDuplicateKind,
} from "./enums.js";
import type { PersonRecord } from "./people.js";
import type { MediaItemRecord, MediaTimelineGroup } from "./photos.js";
import type { TagRecord } from "./tags.js";

// ==========================================
// Explore Discovery DTOs
// ==========================================

export interface GearStatsSummary {
  cameras: { camera: string; count: number }[];
  lenses: { lens: string; count: number }[];
  focalLengths: { range: string; count: number }[];
  apertures: { aperture: string; count: number }[];
  isos: { range: string; count: number }[];
}

export interface SmartTopicSummary {
  id: MediaTopic;
  title: string;
  description: string;
  count: number;
}

export interface PlaceSummary {
  city: string;
  state: string | null;
  country: string;
  countryCode: string | null;
  label: string;
  count: number;
  coverMediaId: string | null;
}

export interface ExploreSummaryResponse {
  totalPhotos: number;
  totalVideos: number;
  totalFavorites: number;
  totalWithOcr: number;
  favoriteCoverId: string | null;
  topRatedCoverId: string | null;
  videoCoverId: string | null;
  totalAlbums: number;
  duplicateGroupsCount: number;
  duplicateReclaimableBytes: number;
  ratingDistribution: { rating: number; count: number }[];
  topics: SmartTopicSummary[];
  places: PlaceSummary[];
  geotaggedPendingPlacesCount: number;
  gear: GearStatsSummary;
  topTags: TagRecord[];
  topPeople: PersonRecord[];
  totalTagsCount?: number;
  totalPeopleCount?: number;
  totalPlacesCount?: number;
  unassignedFacesCount: number;
}

export interface BackfillPlacesResult {
  scannedCount: number;
  updatedCount: number;
  skippedCount: number;
}

export interface DuplicateGroupRecord {
  hash: string;
  sizeBytes: number;
  reclaimableBytes: number;
  count: number;
  items: MediaItemRecord[];
}

export interface DuplicatesResponse {
  groups: DuplicateGroupRecord[];
  totalGroups: number;
  totalDuplicateFiles: number;
  totalReclaimableBytes: number;
  unhashedCount: number;
}

export interface NearDuplicateGroupRecord {
  id: string;
  kind: NearDuplicateKind;
  similarity: number | null;
  reclaimableBytes: number;
  count: number;
  items: MediaItemRecord[];
}

export interface NearDuplicatesResponse {
  groups: NearDuplicateGroupRecord[];
  totalGroups: number;
  totalExtraItems: number;
  totalReclaimableBytes: number;
  hasEmbeddings: boolean;
}

export interface BackfillHashesResult {
  scannedCount: number;
  updatedCount: number;
  errorsCount: number;
}

export interface PixelDuplicateGroupRecord {
  id: string;
  perceptualHash: string;
  similarity: number;
  hammingDistance: number;
  reclaimableBytes: number;
  count: number;
  items: MediaItemRecord[];
}

export interface PixelDuplicatesResponse {
  groups: PixelDuplicateGroupRecord[];
  totalGroups: number;
  totalExtraItems: number;
  totalReclaimableBytes: number;
  unhashedCount: number;
}

export interface BackfillPerceptualHashesResult {
  scannedCount: number;
  updatedCount: number;
  flatSkippedCount: number;
  errorsCount: number;
}

export interface DismissDuplicateGroupRequest {
  mediaIds: string[];
}

export interface DismissDuplicateGroupResponse {
  dismissedPairsCount: number;
}

// ==========================================
// Moments Discovery DTOs
// ==========================================

export interface MomentCoverSummary {
  id: string;
  kind: MomentKind;
  title: string;
  subtitle: string;
  coverMediaId: string;
  coverAspectRatio: number | null;
  coverMediaType: MediaType;
  itemCount: number;
  dateFrom: string;
  dateTo: string;
  yearsAgo?: number | null;
  locationLabel?: string | null;
  isDismissed?: boolean;
}

export interface MomentsListResponse {
  moments: MomentCoverSummary[];
  dismissedCount: number;
}

export interface MomentDetailResponse {
  moment: MomentCoverSummary;
  groups: MediaTimelineGroup[];
  nextCursor: string | null;
  hasMore: boolean;
  totalItems: number;
}
