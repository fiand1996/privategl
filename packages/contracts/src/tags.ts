import type { MediaItemRecord } from "./photos.js";

// ==========================================
// Tag DTOs
// ==========================================

export interface TagRecord {
  id: string;
  name: string;
  color: string | null;
  mediaCount: number;
  createdAt: string;
}

export interface CreateTagInput {
  name: string;
  color?: string;
}

export interface UpdateTagInput {
  name?: string;
  color?: string | null;
}

export interface TagSuggestionItem {
  media: MediaItemRecord;
  score: number;
}

export interface TagSuggestionsResponse {
  tagId: string;
  tagName: string;
  positiveExampleCount: number;
  rejectedExampleCount: number;
  minExamplesRequired: number;
  items: TagSuggestionItem[];
}

export interface TagSuggestionFeedbackInput {
  mediaIds: string[];
}

export interface TagSuggestionFeedbackResult {
  affectedCount: number;
}

export interface MediaTagSuggestionItem {
  tag: TagRecord;
  score: number;
  supportCount: number;
}

export interface MediaTagSuggestionsResponse {
  mediaId: string;
  neighborCount: number;
  items: MediaTagSuggestionItem[];
}
