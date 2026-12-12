import sharp from "sharp";

export const PERCEPTUAL_HASH_FLAT_SENTINEL = "flat";

const PHASH_SIZE = 32;
const DCT_LOW_FREQ = 8;
const FLAT_IMAGE_MIN_STDDEV = 5.0;

const VERIFY_SIZE = 96;
const PATCH_GRID = 12; // 12 x 12 = 144 patches of 8x8 pixels each
const PATCH_DIM = VERIFY_SIZE / PATCH_GRID; // 8

export const PIXEL_DUPLICATE_MAX_HAMMING = 4;
export const PIXEL_DUPLICATE_MAX_ASPECT_DIFF = 0.03;

// Stage-2 RGB local patch diff thresholds (0..255 channel scale)
const MAX_GLOBAL_MAE = 7.5;
const MAX_P95_PATCH_MAE = 16.0;
const MAX_SINGLE_PATCH_MAE = 26.0;

// Precomputed 1D DCT-II cosine table for 8 low frequencies over 32 samples
const COS_TABLE: Float64Array[] = Array.from({ length: DCT_LOW_FREQ }, (_, u) => {
  const row = new Float64Array(PHASH_SIZE);
  const scale = u === 0 ? Math.sqrt(1 / PHASH_SIZE) : Math.sqrt(2 / PHASH_SIZE);
  for (let x = 0; x < PHASH_SIZE; x++) {
    row[x] = scale * Math.cos(((2 * x + 1) * u * Math.PI) / (2 * PHASH_SIZE));
  }
  return row;
});

const HEX_64_REGEX = /^[0-9a-f]{16}$/;

export function isValidPerceptualHash(
  value: string | null | undefined
): value is string {
  return typeof value === "string" && HEX_64_REGEX.test(value);
}

export function canonicalPair(idA: string, idB: string): [string, string] {
  return idA < idB ? [idA, idB] : [idB, idA];
}

export function canonicalPairKey(idA: string, idB: string): string {
  return idA < idB ? `${idA}:${idB}` : `${idB}:${idA}`;
}

/**
 * Computes a 64-bit DCT perceptual hash (16 lowercase hex chars) from an image file.
 * Applies EXIF auto-orientation first so rotated duplicates still match.
 * Returns "flat" for near-uniform/solid images to prevent hash bucket collisions,
 * or null if the file cannot be decoded.
 */
export async function computePerceptualHash(
  imagePath: string
): Promise<string | null> {
  try {
    const raw = await sharp(imagePath)
      .rotate()
      .greyscale()
      .resize(PHASH_SIZE, PHASH_SIZE, {
        fit: "fill",
        kernel: sharp.kernel.lanczos3,
      })
      .raw()
      .toBuffer();

    if (raw.length < PHASH_SIZE * PHASH_SIZE) {
      return null;
    }

    // Flatness guard: reject near-uniform dark/blank images from perceptual buckets
    const pixelCount = PHASH_SIZE * PHASH_SIZE;
    let sum = 0;
    for (let i = 0; i < pixelCount; i++) {
      sum += raw[i]!;
    }
    const mean = sum / pixelCount;
    let varianceSum = 0;
    for (let i = 0; i < pixelCount; i++) {
      const diff = raw[i]! - mean;
      varianceSum += diff * diff;
    }
    const stdDev = Math.sqrt(varianceSum / pixelCount);
    if (stdDev < FLAT_IMAGE_MIN_STDDEV) {
      return PERCEPTUAL_HASH_FLAT_SENTINEL;
    }

    // Separable 2D DCT: first transform rows (32 rows x 8 low freqs)
    const rowTransformed = new Float64Array(PHASH_SIZE * DCT_LOW_FREQ);
    for (let y = 0; y < PHASH_SIZE; y++) {
      const rowOffset = y * PHASH_SIZE;
      const outRowOffset = y * DCT_LOW_FREQ;
      for (let u = 0; u < DCT_LOW_FREQ; u++) {
        const cosRow = COS_TABLE[u]!;
        let acc = 0;
        for (let x = 0; x < PHASH_SIZE; x++) {
          acc += raw[rowOffset + x]! * cosRow[x]!;
        }
        rowTransformed[outRowOffset + u] = acc;
      }
    }

    // Then transform columns (8 x 8 = 64 low-frequency coefficients)
    const dctCoeffs = new Float64Array(DCT_LOW_FREQ * DCT_LOW_FREQ);
    for (let v = 0; v < DCT_LOW_FREQ; v++) {
      const cosCol = COS_TABLE[v]!;
      const outColOffset = v * DCT_LOW_FREQ;
      for (let u = 0; u < DCT_LOW_FREQ; u++) {
        let acc = 0;
        for (let y = 0; y < PHASH_SIZE; y++) {
          acc += rowTransformed[y * DCT_LOW_FREQ + u]! * cosCol[y]!;
        }
        dctCoeffs[outColOffset + u] = acc;
      }
    }

    // Median of the 63 AC coefficients (excluding DC at index 0)
    const acSorted = Array.from(dctCoeffs.subarray(1)).sort((a, b) => a - b);
    const median = acSorted[Math.floor(acSorted.length / 2)]!;

    let hi = 0;
    let lo = 0;
    for (let i = 1; i < 64; i++) {
      if (dctCoeffs[i]! > median) {
        if (i < 32) {
          hi |= 1 << (31 - i);
        } else {
          lo |= 1 << (63 - i);
        }
      }
    }

    const hiHex = (hi >>> 0).toString(16).padStart(8, "0");
    const loHex = (lo >>> 0).toString(16).padStart(8, "0");
    return `${hiHex}${loHex}`;
  } catch {
    return null;
  }
}

function popcount32(x: number): number {
  let v = x >>> 0;
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export function splitHash64(hex: string): [number, number] {
  const hi = parseInt(hex.slice(0, 8), 16) >>> 0;
  const lo = parseInt(hex.slice(8, 16), 16) >>> 0;
  return [hi, lo];
}

export function hammingDistanceSplit(
  hiA: number,
  loA: number,
  hiB: number,
  loB: number
): number {
  return popcount32(hiA ^ hiB) + popcount32(loA ^ loB);
}

export function hammingDistance64(hexA: string, hexB: string): number {
  const [hiA, loA] = splitHash64(hexA);
  const [hiB, loB] = splitHash64(hexB);
  return hammingDistanceSplit(hiA, loA, hiB, loB);
}

/**
 * Splits a 64-bit hash into 5 disjoint bit-bands (13+13+13+13+12 bits).
 * By the Pigeonhole Principle, any two hashes with Hamming distance <= 4
 * are guaranteed to share at least one identical band.
 */
export function extractMultiIndexBands(
  hi: number,
  lo: number
): [number, number, number, number, number] {
  const b0 = (hi >>> 19) & 0x1fff; // bits 63..51 (13 bits)
  const b1 = (hi >>> 6) & 0x1fff; // bits 50..38 (13 bits)
  const b2 = (((hi & 0x3f) << 7) | (lo >>> 25)) & 0x1fff; // bits 37..25 (13 bits)
  const b3 = (lo >>> 12) & 0x1fff; // bits 24..12 (13 bits)
  const b4 = lo & 0x0fff; // bits 11..0 (12 bits)
  return [b0, b1, b2, b3, b4];
}

/**
 * Extracts a 96x96 RGB buffer (auto-oriented, alpha removed) for fast Stage-2
 * local patch pixel verification.
 */
export async function extractVerificationPatchGrid(
  imagePath: string
): Promise<Uint8Array | null> {
  try {
    const raw = await sharp(imagePath)
      .rotate()
      .removeAlpha()
      .resize(VERIFY_SIZE, VERIFY_SIZE, {
        fit: "fill",
        kernel: sharp.kernel.lanczos3,
      })
      .raw()
      .toBuffer();

    if (raw.length !== VERIFY_SIZE * VERIFY_SIZE * 3) {
      return null;
    }
    return raw;
  } catch {
    return null;
  }
}

export interface PixelVerificationResult {
  identical: boolean;
  similarity: number;
  globalMae: number;
  p95PatchMae: number;
  maxPatchMae: number;
}

/**
 * Compares two 96x96 RGB buffers using a 12x12 grid of 8x8 pixel patches.
 * Allows uniform resize/compression noise while rejecting localized edits
 * such as different facial expressions or shifted limbs.
 */
export function compareVerificationGrids(
  bufA: Uint8Array,
  bufB: Uint8Array
): PixelVerificationResult {
  const patchCount = PATCH_GRID * PATCH_GRID;
  const patchMaes = new Float64Array(patchCount);
  const channelsPerPatch = PATCH_DIM * PATCH_DIM * 3;
  let globalDiffSum = 0;

  for (let py = 0; py < PATCH_GRID; py++) {
    for (let px = 0; px < PATCH_GRID; px++) {
      let patchDiffSum = 0;
      const startY = py * PATCH_DIM;
      const startX = px * PATCH_DIM;
      for (let dy = 0; dy < PATCH_DIM; dy++) {
        let idx = ((startY + dy) * VERIFY_SIZE + startX) * 3;
        for (let dx = 0; dx < PATCH_DIM; dx++) {
          patchDiffSum +=
            Math.abs(bufA[idx]! - bufB[idx]!) +
            Math.abs(bufA[idx + 1]! - bufB[idx + 1]!) +
            Math.abs(bufA[idx + 2]! - bufB[idx + 2]!);
          idx += 3;
        }
      }
      const mae = patchDiffSum / channelsPerPatch;
      patchMaes[py * PATCH_GRID + px] = mae;
      globalDiffSum += patchDiffSum;
    }
  }

  const globalMae = globalDiffSum / (VERIFY_SIZE * VERIFY_SIZE * 3);
  const sortedPatches = Array.from(patchMaes).sort((a, b) => a - b);
  const p95PatchMae = sortedPatches[Math.floor(patchCount * 0.95)]!;
  const maxPatchMae = sortedPatches[patchCount - 1]!;

  const identical =
    globalMae <= MAX_GLOBAL_MAE &&
    p95PatchMae <= MAX_P95_PATCH_MAE &&
    maxPatchMae <= MAX_SINGLE_PATCH_MAE;

  const similarity = Number(Math.max(0, Math.min(1, 1 - globalMae / 255)).toFixed(4));

  return {
    identical,
    similarity,
    globalMae: Number(globalMae.toFixed(2)),
    p95PatchMae: Number(p95PatchMae.toFixed(2)),
    maxPatchMae: Number(maxPatchMae.toFixed(2)),
  };
}
