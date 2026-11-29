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
