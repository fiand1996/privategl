import type { MediaTimelineView, MlReindexModule } from "./enums.js";
import type { BoundingBox } from "./people.js";

// ==========================================
// Machine Learning Engine & Semantic Search DTOs
// ==========================================

export interface MlModelInfo {
  name: string | null;
  loaded: boolean;
  provider?: string | null;
}

export interface MlModelsSummary {
  embedding: MlModelInfo;
  faces: MlModelInfo;
  ocr: MlModelInfo;
  illustrationTagger: MlModelInfo;
  photoTagger?: MlModelInfo;
  removeBackground: MlModelInfo;
  upscale: MlModelInfo;
}

export interface MlTextFallbackStatus {
  configured: boolean;
  serviceUrl: string | null;
  online: boolean;
  device: string | null;
  model: string | null;
  modelLoaded: boolean;
  active: boolean;
  compatibleWithSpace: boolean;
}

export interface MlEngineStatusResponse {
  enabled: boolean;
  autoProcess: boolean;
  serviceUrl: string;
  online: boolean;
  semanticSearchAvailable?: boolean;
  textFallback?: MlTextFallbackStatus;
  device: string | null;
  gpuName: string | null;
  vramAllocatedMb: number | null;
  vramTotalMb: number | null;
  model: string | null;
  modelLoaded: boolean;
  models: MlModelsSummary | null;
  queuePaused: boolean;
  queueCounts: {
    waiting: number;
    active: number;
    failed: number;
  };
  spaceStats: {
    semanticEnabledInSpace: boolean;
    totalActiveMedia: number;
    embeddedCount: number;
    pendingCount: number;
    facesEnabledInSpace: boolean;
    totalPhotosInSpace: number;
    facesScannedCount: number;
    facesPendingCount: number;
    facesDetectedCount: number;
    unassignedFacesCount: number;
    peopleClustersCount: number;
    ocrEnabledInSpace: boolean;
    ocrScannedCount: number;
    ocrPendingCount: number;
    illustrationTaggerEnabledInSpace: boolean;
    illustrationTaggedCount: number;
    illustrationPendingCount: number;
    autoTagsEnabledInSpace: boolean;
    autoTaggedCount: number;
    autoTagsPendingCount: number;
    tagsCountInSpace: number;
  };
}

export interface MlReindexRequest {
  modules?: MlReindexModule[];
  mediaIds?: string[];
}

export interface MlSearchByRegionRequest {
  mediaId: string;
  crop: BoundingBox;
  view?: MediaTimelineView;
  limit?: number;
}

export interface MlTriggerIndexResponse {
  queuedCount: number;
  facesQueuedCount: number;
  ocrQueuedCount: number;
  illustrationTaggedQueuedCount: number;
  autoTagsQueuedCount: number;
  alreadyIndexedCount: number;
  skippedDisabled: boolean;
  skippedOffline?: boolean;
  alreadyRunning?: boolean;
  hasMore?: boolean;
  waveSize?: number;
}

export interface MlClusterFacesResponse {
  assignedCount: number;
  newClustersCount: number;
  totalUnassignedEvaluated: number;
}
