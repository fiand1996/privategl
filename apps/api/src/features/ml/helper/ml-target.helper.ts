import { stat } from "node:fs/promises";
import { extname } from "node:path";
import { createScopedLogger } from "../../../common/logger/index.js";
import { ThumbnailService } from "../../photos/service/thumbnail.service.js";

const log = createScopedLogger("MlTargetHelper");

export interface MlEnqueueItem {
  mediaId: string;
  sourcePath: string;
  isVideo: boolean;
}

const OCR_DIRECT_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".bmp"]);
const OCR_DIRECT_MAX_BYTES = 512 * 1024;

export async function resolveReadableImageTargets(
  items: MlEnqueueItem[],
  preferLargeForText = false
): Promise<{ mediaId: string; imagePath: string }[]> {
  const resolved: { mediaId: string; imagePath: string }[] = [];
  for (const item of items) {
    if (preferLargeForText && !item.isVideo) {
      const ext = extname(item.sourcePath).toLowerCase();
      if (OCR_DIRECT_EXTENSIONS.has(ext)) {
        try {
          const st = await stat(item.sourcePath);
          if (st.size > 0 && st.size <= OCR_DIRECT_MAX_BYTES) {
            resolved.push({ mediaId: item.mediaId, imagePath: item.sourcePath });
            continue;
          }
        } catch {
          // Fall through to large thumbnail
        }
      }
    }

    let thumbPath = await ThumbnailService.getOrGenerateThumbnail(
      item.mediaId,
      item.sourcePath,
      preferLargeForText ? "large" : "medium",
      item.isVideo
    );

    if (!thumbPath && !item.isVideo) {
      try {
        const st = await stat(item.sourcePath);
        if (st.size > 0) thumbPath = item.sourcePath;
      } catch {
        thumbPath = null;
      }
    }

    if (thumbPath) {
      resolved.push({ mediaId: item.mediaId, imagePath: thumbPath });
    } else {
      log.warn(
        { mediaId: item.mediaId, sourcePath: item.sourcePath, isVideo: item.isVideo },
        "Skipped ML target: unreadable source file and thumbnail unavailable"
      );
    }
  }
  return resolved;
}
