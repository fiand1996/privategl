/**
 * Converts a raw SQLite BLOB/Buffer into a Float32Array view, or null if invalid.
 */
export function bufferToFloat32(raw: unknown): Float32Array | null {
  if (!Buffer.isBuffer(raw) || raw.byteLength === 0 || raw.byteLength % 4 !== 0) {
    return null;
  }
  return new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
}

/**
 * Serializes a Float32Array into a Node Buffer for SQLite BLOB storage.
 */
export function float32ToBuffer(arr: Float32Array): Buffer {
  return Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
}

/**
 * Computes dot product between two Float32Array vectors.
 */
export function dotProduct(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += a[i]! * b[i]!;
  }
  return sum;
}

/**
 * Computes cosine similarity for L2-normalized Float32Array vectors (returns 0 on length mismatch).
 */
export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
  }
  return dot;
}

/**
 * Computes the L2-normalized centroid of a list of equal-dimension Float32Array vectors.
 */
export function computeNormalizedCentroid(vectors: Float32Array[]): Float32Array | null {
  if (vectors.length === 0) return null;
  const dims = vectors[0].length;
  const sum = new Float32Array(dims);
  let valid = 0;
  for (const vec of vectors) {
    if (vec.length !== dims) continue;
    for (let i = 0; i < dims; i++) sum[i] += vec[i];
    valid++;
  }
  if (valid === 0) return null;
  let normSq = 0;
  for (let i = 0; i < dims; i++) normSq += sum[i] * sum[i];
  const norm = Math.sqrt(normSq) || 1;
  for (let i = 0; i < dims; i++) sum[i] /= norm;
  return sum;
}

/**
 * Packs a list of equal-dimension Float32Array vectors into a single contiguous Buffer.
 */
export function packFloat32Vectors(vectors: Float32Array[]): Buffer | null {
  if (vectors.length === 0) return null;
  const dims = vectors[0].length;
  if (dims === 0) return null;
  const valid = vectors.filter((v) => v.length === dims);
  if (valid.length === 0) return null;

  const packed = new Float32Array(valid.length * dims);
  for (let i = 0; i < valid.length; i++) {
    packed.set(valid[i], i * dims);
  }
  return float32ToBuffer(packed);
}

/**
 * Unpacks a contiguous Buffer of packed Float32Array vectors of known dimensionality.
 */
export function unpackFloat32Vectors(raw: unknown, dims: number): Float32Array[] {
  if (dims <= 0 || !Buffer.isBuffer(raw) || raw.byteLength === 0) return [];
  const bytesPerVec = dims * 4;
  if (raw.byteLength % bytesPerVec !== 0) return [];
  const count = raw.byteLength / bytesPerVec;
  const out: Float32Array[] = [];
  for (let i = 0; i < count; i++) {
    out.push(new Float32Array(raw.buffer, raw.byteOffset + i * bytesPerVec, dims));
  }
  return out;
}

export interface MultiPrototypeOptions {
  maxPrototypes?: number;
  splitThreshold?: number;
  minClusterSize?: number;
  iterations?: number;
}

/**
 * Computes 1..maxPrototypes deterministic L2-normalized sub-centroids using
 * farthest-first seeding followed by spherical k-means refinement.
 * Stays at K=1 when all vectors are already well within `splitThreshold`.
 */
export function computeMultiPrototypes(
  vectors: Float32Array[],
  options: MultiPrototypeOptions = {}
): Float32Array[] {
  if (vectors.length === 0) return [];
  const dims = vectors[0].length;
  const valid = vectors.filter((v) => v.length === dims);
  if (valid.length === 0) return [];

  const maxPrototypes = Math.max(1, options.maxPrototypes ?? 5);
  const splitThreshold = options.splitThreshold ?? 0.72;
  const minClusterSize = Math.max(1, options.minClusterSize ?? 2);
  const iterations = Math.max(1, options.iterations ?? 6);

  const globalCentroid = computeNormalizedCentroid(valid);
  if (!globalCentroid) return [];
  if (valid.length <= 2 || maxPrototypes === 1) {
    return [globalCentroid];
  }

  // Deterministic farthest-first seeding starting from the highest-confidence vector (index 0)
  const seeds: Float32Array[] = [valid[0]];
  while (seeds.length < maxPrototypes && seeds.length < valid.length) {
    let farthestIdx = -1;
    let lowestMaxSim = Infinity;
    for (let i = 0; i < valid.length; i++) {
      let maxSim = -Infinity;
      for (const s of seeds) {
        const sim = cosineSimilarity(valid[i], s);
        if (sim > maxSim) maxSim = sim;
      }
      if (maxSim < lowestMaxSim) {
        lowestMaxSim = maxSim;
        farthestIdx = i;
      }
    }
    if (farthestIdx === -1 || lowestMaxSim >= splitThreshold) {
      break;
    }
    seeds.push(valid[farthestIdx]);
  }

  if (seeds.length === 1) {
    return [globalCentroid];
  }

  // Spherical k-means refinement
  let centers = seeds.slice();
  let buckets: Float32Array[][] = [];
  for (let iter = 0; iter < iterations; iter++) {
    buckets = Array.from({ length: centers.length }, () => []);
    for (const v of valid) {
      let bestIdx = 0;
      let bestSim = -Infinity;
      for (let c = 0; c < centers.length; c++) {
        const sim = cosineSimilarity(v, centers[c]);
        if (sim > bestSim) {
          bestSim = sim;
          bestIdx = c;
        }
      }
      buckets[bestIdx].push(v);
    }

    const nextCenters: Float32Array[] = [];
    for (const bucket of buckets) {
      if (bucket.length === 0) continue;
      const c = computeNormalizedCentroid(bucket);
      if (c) nextCenters.push(c);
    }
    if (nextCenters.length === 0) return [globalCentroid];
    centers = nextCenters;
  }

  // Final assignment to measure cluster support and filter tiny noisy clusters when large enough
  buckets = Array.from({ length: centers.length }, () => []);
  for (const v of valid) {
    let bestIdx = 0;
    let bestSim = -Infinity;
    for (let c = 0; c < centers.length; c++) {
      const sim = cosineSimilarity(v, centers[c]);
      if (sim > bestSim) {
        bestSim = sim;
        bestIdx = c;
      }
    }
    buckets[bestIdx].push(v);
  }

  const effectiveMinSize = valid.length <= maxPrototypes ? 1 : minClusterSize;
  const kept = centers
    .map((center, idx) => ({ center, size: buckets[idx].length }))
    .filter((entry) => entry.size >= effectiveMinSize)
    .sort((a, b) => b.size - a.size);

  if (kept.length === 0) {
    return [globalCentroid];
  }

  return kept.map((entry) => entry.center);
}
