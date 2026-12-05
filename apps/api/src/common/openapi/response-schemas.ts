import { z } from "zod";
import {
  AlbumType,
  DetectionSource,
  MediaTopic,
  MediaType,
  ScanStatus,
  SpaceMlPreset,
  SpaceRole,
  UserRole,
  UserStatus,
} from "@repo/contracts";
import { AppearanceSettingsSchema } from "../../features/auth/dto/auth.dto.js";
import { SmartAlbumRuleSchema } from "../../features/albums/dto/album.dto.js";

export const PaginationMetaSchema = z.object({
  page: z.number(),
  limit: z.number(),
  total: z.number(),
  totalPages: z.number(),
  hasNext: z.boolean(),
  hasPrev: z.boolean(),
});

export const ServiceHealthStatusSchema = z.object({
  status: z.enum(["up", "down", "degraded"]),
  message: z.string().optional(),
  responseTimeMs: z.number().optional(),
});

export const HealthCheckResultSchema = z.object({
  status: z.enum(["ok", "degraded", "error"]),
  version: z.string(),
  apiVersion: z.number().optional(),
  minMobileVersion: z.string().optional(),
  recommendedMobileVersion: z.string().optional(),
  uptime: z.object({
    seconds: z.number(),
    formatted: z.string(),
  }),
  timestamp: z.string(),
  memory: z.object({
    rss: z.string(),
    heapTotal: z.string(),
    heapUsed: z.string(),
  }),
  services: z.object({
    database: ServiceHealthStatusSchema,
    redis: ServiceHealthStatusSchema,
  }),
});

export const AuthSetupStatusSchema = z.object({
  needsSetup: z.boolean(),
  registrationOpen: z.boolean(),
});

export const AuthUserSchema = z.object({
  id: z.string(),
  username: z.string(),
  email: z.string().nullable().optional(),
  role: z.nativeEnum(UserRole),
  status: z.nativeEnum(UserStatus),
  twoFactorEnabled: z.boolean().optional(),
  appearance: AppearanceSettingsSchema.nullable().optional(),
  lastLoginAt: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const AuthTokenResultSchema = z.object({
  token: z.string(),
  refreshToken: z.string().optional(),
  user: AuthUserSchema,
});

export const LoginResultSchema = z.union([
  AuthTokenResultSchema.extend({ requiresTwoFactor: z.literal(false) }),
  z.object({
    requiresTwoFactor: z.literal(true),
    challengeToken: z.string(),
  }),
]);

export const SpaceMlConfigSchema = z.object({
  preset: z.nativeEnum(SpaceMlPreset),
  enableSemanticSearch: z.boolean(),
  enableOcr: z.boolean(),
  enableFaceDetection: z.boolean(),
  enableIllustrationTagger: z.boolean(),
  enableAutoTags: z.boolean(),
});

export const SpaceRecordSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  isDefault: z.boolean(),
  role: z.nativeEnum(SpaceRole),
  libraryCount: z.number(),
  memberCount: z.number(),
  mlConfig: SpaceMlConfigSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const TagRecordSchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string().nullable(),
  mediaCount: z.number(),
  createdAt: z.string(),
});

export const BoundingBoxSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});

export const MediaFaceRecordSchema = z.object({
  id: z.string(),
  mediaId: z.string(),
  personId: z.string().nullable(),
  personName: z.string().nullable(),
  boundingBox: BoundingBoxSchema.nullable(),
  confidence: z.number().nullable(),
  detectionSource: z.nativeEnum(DetectionSource),
  modelName: z.string().nullable(),
  createdAt: z.string(),
});

export const MediaItemRecordSchema = z.object({
  id: z.string(),
  libraryId: z.string(),
  directoryPath: z.string(),
  filename: z.string(),
  relativePath: z.string(),
  absolutePath: z.string(),
  mediaType: z.nativeEnum(MediaType),
  mimeType: z.string(),
  sizeBytes: z.number(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  aspectRatio: z.number().nullable(),
  durationSeconds: z.number().nullable(),
  takenAt: z.string().nullable(),
  fileCreatedAt: z.string(),
  fileModifiedAt: z.string(),
  hash: z.string().nullable(),
  isFavorite: z.boolean(),
  rating: z.number(),
  title: z.string().nullable(),
  description: z.string().nullable(),
  ocrText: z.string().nullable().optional(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  locationCity: z.string().nullable(),
  locationState: z.string().nullable(),
  locationCountry: z.string().nullable(),
  locationCountryCode: z.string().nullable(),
  locationName: z.string().nullable(),
  cameraMake: z.string().nullable(),
  cameraModel: z.string().nullable(),
  lensModel: z.string().nullable(),
  focalLength: z.number().nullable(),
  aperture: z.number().nullable(),
  iso: z.number().nullable(),
  shutterSpeed: z.string().nullable(),
  orientation: z.number().nullable(),
  hasThumbnail: z.boolean(),
  isAnimated: z.boolean(),
  isSphere360: z.boolean(),
  isArchived: z.boolean(),
  trashedAt: z.string().nullable(),
  tags: z.array(TagRecordSchema).optional(),
  faces: z.array(MediaFaceRecordSchema).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const MediaTimelineGroupSchema = z.object({
  dateKey: z.string(),
  dateLabel: z.string(),
  locationLabel: z.string().nullable().optional(),
  items: z.array(MediaItemRecordSchema),
});

export const MediaTimelineResponseSchema = z.object({
  groups: z.array(MediaTimelineGroupSchema),
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
  totalItems: z.number(),
});

export const AlbumRecordSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  albumType: z.nativeEnum(AlbumType),
  directoryPath: z.string().nullable(),
  libraryId: z.string().nullable(),
  coverMediaId: z.string().nullable(),
  smartQuery: SmartAlbumRuleSchema.nullable(),
  coverItem: MediaItemRecordSchema.nullable().optional(),
  itemCount: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const AlbumsListResponseSchema = z.object({
  items: z.array(AlbumRecordSchema),
  pagination: PaginationMetaSchema,
});

export const PersonRecordSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  thumbnailMediaId: z.string().nullable(),
  representativeFaceId: z.string().nullable(),
  isHidden: z.boolean(),
  mediaCount: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ExploreSummaryResponseSchema = z.object({
  totalPhotos: z.number(),
  totalVideos: z.number(),
  totalFavorites: z.number(),
  totalWithOcr: z.number(),
  favoriteCoverId: z.string().nullable(),
  topRatedCoverId: z.string().nullable(),
  videoCoverId: z.string().nullable(),
  totalAlbums: z.number(),
  duplicateGroupsCount: z.number(),
  duplicateReclaimableBytes: z.number(),
  ratingDistribution: z.array(z.object({ rating: z.number(), count: z.number() })),
  topics: z.array(
    z.object({
      id: z.nativeEnum(MediaTopic),
      title: z.string(),
      description: z.string(),
      count: z.number(),
    })
  ),
  places: z.array(
    z.object({
      city: z.string(),
      state: z.string().nullable(),
      country: z.string(),
      countryCode: z.string().nullable(),
      label: z.string(),
      count: z.number(),
      coverMediaId: z.string().nullable(),
    })
  ),
  geotaggedPendingPlacesCount: z.number(),
  gear: z.object({
    cameras: z.array(z.object({ camera: z.string(), count: z.number() })),
    lenses: z.array(z.object({ lens: z.string(), count: z.number() })),
    focalLengths: z.array(z.object({ range: z.string(), count: z.number() })),
    apertures: z.array(z.object({ aperture: z.string(), count: z.number() })),
    isos: z.array(z.object({ range: z.string(), count: z.number() })),
  }),
  topTags: z.array(TagRecordSchema),
  topPeople: z.array(PersonRecordSchema),
  totalTagsCount: z.number().optional(),
  totalPeopleCount: z.number().optional(),
  totalPlacesCount: z.number().optional(),
  unassignedFacesCount: z.number(),
});

export const FolderBrowseResponseSchema = z.object({
  libraryId: z.string(),
  libraryName: z.string(),
  currentPath: z.string(),
  breadcrumbs: z.array(z.object({ name: z.string(), path: z.string() })),
  folders: z.array(
    z.object({
      name: z.string(),
      path: z.string(),
      itemCount: z.number(),
      coverMediaId: z.string().nullable(),
    })
  ),
  media: z.array(MediaItemRecordSchema),
  totalFolders: z.number(),
  totalMedia: z.number(),
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
});

export const FolderUploadResultSchema = z.object({
  item: MediaItemRecordSchema,
  finalFilename: z.string(),
  renamed: z.boolean(),
});

export const LibraryRecordSchema = z.object({
  id: z.string(),
  spaceId: z.string(),
  name: z.string(),
  path: z.string(),
  isEnabled: z.boolean(),
  autoScan: z.boolean(),
  lastScannedAt: z.string().nullable(),
  scanStatus: z.nativeEnum(ScanStatus),
  itemCount: z.number(),
  thumbnailCount: z.number().optional(),
  coverMediaId: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
