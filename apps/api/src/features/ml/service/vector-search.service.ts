import { and, eq } from "drizzle-orm";
import { db } from "../../../common/db/index.js";
import { mediaEmbeddings } from "../schema/ml.schema.js";

interface SpaceVectorCache {
  ids: string[];
  dimensions: number;
  model: string;
  matrix: Float32Array;
}

export interface VectorSearchMatch {
  mediaId: string;
  score: number;
}

export class VectorSearchService {
  private static cache = new Map<string, SpaceVectorCache>();

  public static invalidateSpace(spaceId: string): void {
    const prefix = `${spaceId}::`;
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) {
        this.cache.delete(key);
      }
    }
  }

  private static getSpaceIndex(spaceId: string, modelFilter?: string): SpaceVectorCache | null {
    const cacheKey = `${spaceId}::${modelFilter ?? "__default__"}`;
    const cached = this.cache.get(cacheKey);
    if (cached && (!modelFilter || cached.model === modelFilter)) {
      return cached;
    }

    const rows = modelFilter
      ? db
          .select({
            mediaId: mediaEmbeddings.mediaId,
            model: mediaEmbeddings.model,
            dimensions: mediaEmbeddings.dimensions,
            vectorBlob: mediaEmbeddings.vectorBlob,
          })
          .from(mediaEmbeddings)
          .where(
            and(
              eq(mediaEmbeddings.spaceId, spaceId),
              eq(mediaEmbeddings.model, modelFilter)
            )
          )
          .all()
      : db
          .select({
            mediaId: mediaEmbeddings.mediaId,
            model: mediaEmbeddings.model,
            dimensions: mediaEmbeddings.dimensions,
            vectorBlob: mediaEmbeddings.vectorBlob,
          })
          .from(mediaEmbeddings)
          .where(eq(mediaEmbeddings.spaceId, spaceId))
          .all();

    if (rows.length === 0) return null;

    // Group on the requested or dominant model so dimensions remain uniform
    let targetModel = modelFilter;
    if (!targetModel) {
      const counts = new Map<string, number>();
      for (const r of rows) {
        counts.set(r.model, (counts.get(r.model) ?? 0) + 1);
      }
      let bestCount = -1;
      for (const [m, c] of counts.entries()) {
        if (c > bestCount) {
          bestCount = c;
          targetModel = m;
        }
      }
      targetModel = targetModel || rows[0].model;
    }
    const filtered = rows.filter(
      (r) => r.model === targetModel && r.dimensions > 0 && r.vectorBlob.byteLength === r.dimensions * 4
    );
    if (filtered.length === 0) return null;

    const dims = filtered[0].dimensions;
    const uniformRows = filtered.filter((r) => r.dimensions === dims);
    const matrix = new Float32Array(uniformRows.length * dims);
    const ids: string[] = new Array(uniformRows.length);

    for (let i = 0; i < uniformRows.length; i++) {
      const row = uniformRows[i];
      ids[i] = row.mediaId;
      const buf = row.vectorBlob;
      const view = new Float32Array(
        buf.buffer,
        buf.byteOffset,
        dims
      );
      matrix.set(view, i * dims);
    }

    const index: SpaceVectorCache = {
      ids,
      dimensions: dims,
      model: targetModel,
      matrix,
    };
    this.cache.set(cacheKey, index);
    return index;
  }

  public static upsertEmbedding(params: {
    mediaId: string;
    spaceId: string;
    model: string;
    vector: number[];
  }): void {
    const f32 = new Float32Array(params.vector);
    const blob = Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength);
    db.insert(mediaEmbeddings)
      .values({
        mediaId: params.mediaId,
        spaceId: params.spaceId,
        model: params.model,
        dimensions: f32.length,
        vectorBlob: blob,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: mediaEmbeddings.mediaId,
        set: {
          spaceId: params.spaceId,
          model: params.model,
          dimensions: f32.length,
          vectorBlob: blob,
          updatedAt: new Date(),
        },
      })
      .run();

    this.invalidateSpace(params.spaceId);
  }

  public static searchByVector(
    spaceId: string,
    queryVector: number[],
    options: {
      model?: string;
      limit?: number;
      minScore?: number;
      excludeMediaId?: string;
      allowedIds?: Set<string>;
    } = {}
  ): VectorSearchMatch[] {
    const index = this.getSpaceIndex(spaceId, options.model);
    if (!index || index.dimensions !== queryVector.length) {
      return [];
    }

    const limit = Math.min(Math.max(options.limit ?? 160, 1), 1000);
    // SigLIP uses sigmoid calibration (scores commonly sit in 0.03-0.18 range), vs 0.18+ for softmax CLIP
    const defaultMin = index.model.toLowerCase().includes("siglip") ? 0.025 : 0.12;
    const minScore = options.minScore ?? defaultMin;

    const dims = index.dimensions;
    const count = index.ids.length;
    const q = Float32Array.from(queryVector);
    const { matrix, ids } = index;
    const allowedIds = options.allowedIds;

    const matches: VectorSearchMatch[] = [];
    for (let i = 0; i < count; i++) {
      const id = ids[i];
      if (options.excludeMediaId && id === options.excludeMediaId) continue;
      if (allowedIds && !allowedIds.has(id)) continue;
      const offset = i * dims;
      let dot = 0;
      for (let d = 0; d < dims; d++) {
        dot += matrix[offset + d] * q[d];
      }
      if (dot >= minScore) {
        matches.push({ mediaId: id, score: dot });
      }
    }

    matches.sort((a, b) => b.score - a.score);
    return matches.slice(0, limit);
  }

  public static findSimilarToMedia(
    spaceId: string,
    mediaId: string,
    limit = 120,
    allowedIds?: Set<string>
  ): VectorSearchMatch[] {
    const row = db
      .select({
        model: mediaEmbeddings.model,
        dimensions: mediaEmbeddings.dimensions,
        vectorBlob: mediaEmbeddings.vectorBlob,
      })
      .from(mediaEmbeddings)
      .where(eq(mediaEmbeddings.mediaId, mediaId))
      .get();

    if (!row || row.dimensions <= 0 || row.vectorBlob.byteLength !== row.dimensions * 4) {
      return [];
    }

    const vec = Array.from(
      new Float32Array(
        row.vectorBlob.buffer,
        row.vectorBlob.byteOffset,
        row.dimensions
      )
    );

    return this.searchByVector(spaceId, vec, {
      model: row.model,
      limit,
      minScore: 0.45,
      excludeMediaId: mediaId,
      allowedIds,
    });
  }
}
