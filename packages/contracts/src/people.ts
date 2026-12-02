import type { DetectionSource } from "./enums.js";

// ==========================================
// People & Face DTOs (AI-Ready)
// ==========================================

export interface BoundingBox {
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
  width: number; // 0..1 normalized
  height: number; // 0..1 normalized
}

export interface PersonRecord {
  id: string;
  name: string | null;
  thumbnailMediaId: string | null;
  representativeFaceId: string | null;
  isHidden: boolean;
  mediaCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface UnassignedFaceRecord {
  id: string;
  mediaId: string;
  filename: string;
  boundingBox: BoundingBox | null;
  confidence: number | null;
  createdAt: string;
}

export interface AssignExistingFaceInput {
  personId?: string;
  newPersonName?: string;
}

export interface CreatePersonInput {
  name: string;
  thumbnailMediaId?: string;
}

export interface UpdatePersonInput {
  name?: string;
  thumbnailMediaId?: string | null;
  isHidden?: boolean;
}

export interface MergePeopleInput {
  sourcePersonId?: string;
  sourcePersonIds?: string[];
  targetPersonId: string;
}

export interface MediaFaceRecord {
  id: string;
  mediaId: string;
  personId: string | null;
  personName?: string | null;
  boundingBox: BoundingBox | null;
  confidence: number | null;
  detectionSource: DetectionSource;
  modelName: string | null;
  createdAt: string;
}

export interface AssignFaceToPersonInput {
  personId?: string;
  newPersonName?: string;
  boundingBox?: BoundingBox;
}

export type AssignFaceInput = AssignFaceToPersonInput;
