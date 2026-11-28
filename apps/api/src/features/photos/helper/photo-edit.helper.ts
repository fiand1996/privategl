import { existsSync } from "node:fs";
import { basename, extname, join } from "node:path";
import sharp, { type Sharp } from "sharp";
import exifr from "exifr";
import { and, eq } from "drizzle-orm";
import { MediaType, PhotoEditCropRect } from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import { mediaItems } from "../schema/photo.schema.js";
import { libraries } from "../../libraries/schema/library.schema.js";
import { BadRequestError, NotFoundError } from "../../../common/errors/index.js";
import { RAW_EXTENSIONS } from "../../../common/constants/media.constants.js";

export const EDITABLE_RASTER_EXTS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".avif",
  ".tiff",
  ".tif",
  ".gif",
]);

export function pruneAiPreviewCache<T extends { createdAt: number }>(
  cache: Map<string, T>,
  ttlMs: number,
  maxEntries: number
): void {
  const now = Date.now();
  for (const [token, entry] of cache.entries()) {
    if (now - entry.createdAt > ttlMs) {
      cache.delete(token);
    }
  }
  while (cache.size >= maxEntries) {
    const oldest = cache.keys().next().value;
    if (!oldest) break;
    cache.delete(oldest);
  }
}

export function resolveEditedCopyPath(
  dirPath: string,
  originalFilename: string,
  targetExt: string
): { destPath: string; finalFilename: string } {
  const cleanName = basename(originalFilename).normalize("NFC");
  const origExt = extname(cleanName);
  const rawStem = basename(cleanName, origExt).replace(/_edited(?:_\d+)?$/i, "");

  let candidate = `${rawStem}_edited${targetExt}`;
  let counter = 2;
  while (existsSync(join(dirPath, candidate))) {
    candidate = `${rawStem}_edited_${counter}${targetExt}`;
    counter++;
  }

  return {
    destPath: join(dirPath, candidate),
    finalFilename: candidate,
  };
}

export function applyOutputFormat(pipeline: Sharp, targetExt: string): Sharp {
  switch (targetExt) {
    case ".jpg":
    case ".jpeg":
      return pipeline.jpeg({ quality: 92, mozjpeg: true });
    case ".png":
      return pipeline.png();
    case ".webp":
      return pipeline.webp({ quality: 90 });
    case ".avif":
      return pipeline.avif({ quality: 85 });
    case ".tiff":
    case ".tif":
      return pipeline.tiff({ quality: 90 });
    case ".gif":
      return pipeline.gif();
    default:
      return pipeline.jpeg({ quality: 92, mozjpeg: true });
  }
}

export async function transformImageBuffer(
  sharpInput: string | Buffer,
  rotate?: 0 | 90 | 180 | 270,
  crop?: PhotoEditCropRect,
  animated = false
): Promise<{ buffer: Buffer; width: number; height: number }> {
  const rotatedPipeline = sharp(sharpInput, {
    failOn: "none",
    limitInputPixels: false,
    animated,
  }).rotate();

  if (rotate) {
    rotatedPipeline.rotate(rotate);
  }

  const { data: rotatedBuf, info: rotatedInfo } = await rotatedPipeline.toBuffer({
    resolveWithObject: true,
  });

  if (!crop) {
    return {
      buffer: rotatedBuf,
      width: rotatedInfo.width,
      height: rotatedInfo.height,
    };
  }

  const baseWidth = rotatedInfo.width;
  const baseHeight = rotatedInfo.height;
  const left = Math.max(0, Math.min(crop.left, baseWidth - 1));
  const top = Math.max(0, Math.min(crop.top, baseHeight - 1));
  const width = Math.max(1, Math.min(crop.width, baseWidth - left));
  const height = Math.max(1, Math.min(crop.height, baseHeight - top));

  const croppedBuf = await sharp(rotatedBuf, {
    failOn: "none",
    limitInputPixels: false,
    animated,
  })
    .extract({ left, top, width, height })
    .toBuffer();

  return { buffer: croppedBuf, width, height };
}

export async function resolveEditableSource(id: string, spaceId: string) {
  const row = db
    .select()
    .from(mediaItems)
    .where(and(eq(mediaItems.id, id), eq(mediaItems.spaceId, spaceId)))
    .get();

  if (!row) {
    throw new NotFoundError(`Media item with ID ${id} not found`);
  }

  if (row.mediaType !== MediaType.PHOTO) {
    throw new BadRequestError("Only photo files can be edited");
  }

  if (!existsSync(row.absolutePath)) {
    throw new NotFoundError("Source image file not found on disk");
  }

  const library = db
    .select()
    .from(libraries)
    .where(eq(libraries.id, row.libraryId))
    .get();

  if (!library) {
    throw new NotFoundError("Parent library not found");
  }

  const sourceExt = extname(row.absolutePath).toLowerCase();
  const isRaw = RAW_EXTENSIONS.has(sourceExt);
  const isEditableRaster = EDITABLE_RASTER_EXTS.has(sourceExt);

  if (!isEditableRaster && !isRaw && sourceExt !== ".bmp") {
    throw new BadRequestError(`Unsupported image format for editing: ${sourceExt}`);
  }

  let sharpInput: string | Buffer = row.absolutePath;
  if (isRaw) {
    const thumbBuf = await exifr.thumbnail(row.absolutePath).catch(() => undefined);
    if (!thumbBuf || thumbBuf.byteLength === 0) {
      throw new BadRequestError("Could not extract editable preview from this Camera RAW file");
    }
    sharpInput = Buffer.from(thumbBuf);
  }

  return { row, library, sourceExt, isRaw, isEditableRaster, sharpInput };
}
