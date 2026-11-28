import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";

export function getMimeType(ext: string): string {
  switch (ext.toLowerCase()) {
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".png":
      return "image/png";
    case ".webp":
      return "image/webp";
    case ".heic":
      return "image/heic";
    case ".heif":
      return "image/heif";
    case ".tiff":
    case ".tif":
      return "image/tiff";
    case ".avif":
      return "image/avif";
    case ".gif":
      return "image/gif";
    case ".bmp":
      return "image/bmp";
    // Camera RAW MIME fallbacks
    case ".dng":
      return "image/x-adobe-dng";
    case ".cr2":
      return "image/x-canon-cr2";
    case ".cr3":
      return "image/x-canon-cr3";
    case ".nef":
      return "image/x-nikon-nef";
    case ".arw":
      return "image/x-sony-arw";
    case ".rw2":
      return "image/x-panasonic-rw2";
    case ".orf":
      return "image/x-olympus-orf";
    case ".pef":
      return "image/x-pentax-pef";
    case ".raf":
      return "image/x-fuji-raf";
    case ".mp4":
      return "video/mp4";
    case ".mov":
      return "video/quicktime";
    case ".mkv":
      return "video/x-matroska";
    case ".webm":
      return "video/webm";
    case ".avi":
      return "video/x-msvideo";
    case ".m4v":
      return "video/x-m4v";
    default:
      return "application/octet-stream";
  }
}

export function generateDeterministicId(libraryId: string, relPath: string): string {
  return createHash("sha256")
    .update(`${libraryId}:${relPath}`)
    .digest("hex")
    .substring(0, 32);
}

/**
 * Computes a streaming SHA-256 content hash for exact duplicate detection
 * with constant memory usage regardless of file size.
 */
export function computeFileHash(absolutePath: string): Promise<string | null> {
  return new Promise((resolveHash) => {
    const hash = createHash("sha256");
    const stream = createReadStream(absolutePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolveHash(hash.digest("hex")));
    stream.on("error", () => resolveHash(null));
  });
}

export function sanitizeExifForJson(exifData: Record<string, unknown>): string | null {
  try {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(exifData)) {
      // Strip huge raw binary blobs (MakerNote, nested Buffers, etc.) to keep SQLite lean at 100k+ scale
      if (
        k === "MakerNote" ||
        k === "thumbnail" ||
        v instanceof Uint8Array ||
        Buffer.isBuffer(v)
      ) {
        continue;
      }
      clean[k] = v;
    }
    return Object.keys(clean).length > 0 ? JSON.stringify(clean) : null;
  } catch {
    return null;
  }
}
