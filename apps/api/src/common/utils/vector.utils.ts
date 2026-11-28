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
