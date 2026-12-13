import { and, eq } from "drizzle-orm";
import { db } from "../../../common/db/index.js";
import { mediaEmbeddings } from "../schema/ml.schema.js";

interface SpaceVectorCache {
  ids: string[];
  idToIndex: Map<string, number>;
  dimensions: number;
  model: string;
  matrix: Float32Array;
  centeredMatrix: Float32Array | null;
}

const MIN_SPACE_SIZE_FOR_CENTERING = 20;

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
    const idToIndex = new Map<string, number>();

    for (let i = 0; i < uniformRows.length; i++) {
      const row = uniformRows[i];
      ids[i] = row.mediaId;
      idToIndex.set(row.mediaId, i);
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
      idToIndex,
      dimensions: dims,
      model: targetModel,
      matrix,
      centeredMatrix: null,
    };
    this.cache.set(cacheKey, index);
    return index;
  }

  /**
   * Lazily builds a space-mean-centered, L2-normalized copy of the vector matrix
   * to remove SigLIP's anisotropic cone bias (random pairwise cosine ~0.55 -> ~0.0).
   * Returns null for very small Spaces (< 20 embeddings) where centering can overfit.
   */
  private static getCenteredMatrix(index: SpaceVectorCache): Float32Array | null {
    const count = index.ids.length;
    if (count < MIN_SPACE_SIZE_FOR_CENTERING) return null;
    if (index.centeredMatrix) return index.centeredMatrix;

    const dims = index.dimensions;
    const raw = index.matrix;
    const mean = new Float32Array(dims);
    for (let i = 0; i < count; i++) {
      const off = i * dims;
      for (let d = 0; d < dims; d++) mean[d] += raw[off + d];
    }
    const invCount = 1 / count;
    for (let d = 0; d < dims; d++) mean[d] *= invCount;

    const centered = new Float32Array(count * dims);
    for (let i = 0; i < count; i++) {
      const off = i * dims;
      let normSq = 0;
      for (let d = 0; d < dims; d++) {
        const val = raw[off + d] - mean[d];
        centered[off + d] = val;
        normSq += val * val;
      }
      const norm = Math.sqrt(normSq) || 1;
      for (let d = 0; d < dims; d++) centered[off + d] /= norm;
    }

    index.centeredMatrix = centered;
    return centered;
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
    allowedIds?: Set<string>,
    minScore = 0.45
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
      minScore,
      excludeMediaId: mediaId,
      allowedIds,
    });
  }

  /**
   * Finds nearest visual neighbors for a media item using space-mean-centered
   * embeddings when the Space has enough items (>= 20), falling back to raw
   * cosine similarity for small Spaces.
   */
  public static findCenteredNeighborsForMedia(
    spaceId: string,
    mediaId: string,
    options: { limit?: number; centeredMinScore?: number; rawMinScore?: number } = {}
  ): { matches: VectorSearchMatch[]; centered: boolean } {
    const index = this.getSpaceIndex(spaceId);
    if (!index) return { matches: [], centered: false };

    const rowIdx = index.idToIndex.get(mediaId);
    if (rowIdx === undefined) return { matches: [], centered: false };

    const centeredMat = this.getCenteredMatrix(index);
    const useCentered = centeredMat !== null;
    const mat = centeredMat ?? index.matrix;
    const dims = index.dimensions;
    const count = index.ids.length;
    const targetOffset = rowIdx * dims;
    const minScore = useCentered
      ? (options.centeredMinScore ?? 0.28)
      : (options.rawMinScore ?? 0.65);
    const limit = Math.min(Math.max(options.limit ?? 18, 1), 100);

    const matches: VectorSearchMatch[] = [];
    for (let i = 0; i < count; i++) {
      if (i === rowIdx) continue;
      const off = i * dims;
      let dot = 0;
      for (let d = 0; d < dims; d++) {
        dot += mat[off + d] * mat[targetOffset + d];
      }
      if (dot >= minScore) {
        matches.push({ mediaId: index.ids[i], score: dot });
      }
    }

    matches.sort((a, b) => b.score - a.score);
    return { matches: matches.slice(0, limit), centered: useCentered };
  }

  public static getVectorsForMediaIds(
    spaceId: string,
    mediaIds: string[],
    maxCount?: number,
    options: { preferCentered?: boolean } = {}
  ): { vectors: Float32Array[]; dimensions: number; centered: boolean } {
    const index = this.getSpaceIndex(spaceId);
    if (!index || mediaIds.length === 0) {
      return { vectors: [], dimensions: 0, centered: false };
    }

    const centeredMat = options.preferCentered ? this.getCenteredMatrix(index) : null;
    const mat = centeredMat ?? index.matrix;
    const { dimensions, idToIndex } = index;
    const cap = maxCount && maxCount > 0 ? maxCount : mediaIds.length;
    const vectors: Float32Array[] = [];

    for (const id of mediaIds) {
      if (vectors.length >= cap) break;
      const rowIdx = idToIndex.get(id);
      if (rowIdx === undefined) continue;
      const offset = rowIdx * dimensions;
      vectors.push(mat.subarray(offset, offset + dimensions));
    }

    return { vectors, dimensions, centered: centeredMat !== null };
  }

  public static scoreByPrototypes(
    spaceId: string,
    params: {
      positivePrototypes: Float32Array[];
      globalPositiveCentroid: Float32Array;
      negativePrototypes?: Float32Array[];
      excludeIds: Set<string>;
      minScore: number;
      limit: number;
      preferCentered?: boolean;
      hardNegativeThreshold?: number;
    }
  ): VectorSearchMatch[] {
    const index = this.getSpaceIndex(spaceId);
    if (
      !index ||
      params.positivePrototypes.length === 0 ||
      params.globalPositiveCentroid.length !== index.dimensions
    ) {
      return [];
    }

    const centeredMat = params.preferCentered ? this.getCenteredMatrix(index) : null;
    const matrix = centeredMat ?? index.matrix;
    const { ids, dimensions } = index;
    const count = ids.length;
    const posProtos = params.positivePrototypes.filter((p) => p.length === dimensions);
    if (posProtos.length === 0) return [];
    const globalCentroid = params.globalPositiveCentroid;
    const negProtos = (params.negativePrototypes ?? []).filter((p) => p.length === dimensions);
    const hasNeg = negProtos.length > 0;
    const minScore = params.minScore;
    const hardNegThreshold = params.hardNegativeThreshold ?? (centeredMat ? 0.72 : 0.86);
    const excludeIds = params.excludeIds;

    const matches: VectorSearchMatch[] = [];

    for (let i = 0; i < count; i++) {
      const id = ids[i];
      if (excludeIds.has(id)) continue;

      const offset = i * dimensions;

      let maxPosSim = -Infinity;
      for (let p = 0; p < posProtos.length; p++) {
        const proto = posProtos[p];
        let dot = 0;
        for (let d = 0; d < dimensions; d++) {
          dot += matrix[offset + d] * proto[d];
        }
        if (dot > maxPosSim) maxPosSim = dot;
      }

      let centroidSim = 0;
      for (let d = 0; d < dimensions; d++) {
        centroidSim += matrix[offset + d] * globalCentroid[d];
      }

      // 50/50 blend of multi-prototype recall and global centroid coherence
      const posScore = 0.5 * maxPosSim + 0.5 * centroidSim;
      if (posScore < minScore) continue;

      let finalScore = posScore;
      if (hasNeg) {
        let maxNegSim = -Infinity;
        for (let n = 0; n < negProtos.length; n++) {
          const neg = negProtos[n];
          let dot = 0;
          for (let d = 0; d < dimensions; d++) {
            dot += matrix[offset + d] * neg[d];
          }
          if (dot > maxNegSim) maxNegSim = dot;
        }
        // Hard suppress candidates virtually identical to a rejected negative
        if (maxNegSim >= hardNegThreshold) continue;
        // Soft margin penalty when candidate leans close to rejected examples
        const margin = posScore - 0.05;
        if (maxNegSim > margin) {
          finalScore -= (maxNegSim - margin) * 1.5;
        }
        if (finalScore < minScore) continue;
      }

      matches.push({ mediaId: id, score: finalScore });
    }

    matches.sort((a, b) => b.score - a.score);
    return matches.slice(0, params.limit);
  }
}
