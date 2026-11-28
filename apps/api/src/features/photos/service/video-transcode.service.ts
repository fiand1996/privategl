import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { rename, stat, unlink } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { resolveDataDir } from "../../../common/config/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { VideoProbeMetadata, VideoThumbnailService } from "./video-thumbnail.service.js";

const log = createScopedLogger("VideoTranscodeService");

const VIDEO_CACHE_DIR = resolveDataDir("data/video-cache");
const MAX_CONCURRENT_TRANSCODES = 2;

const NATIVE_MP4_EXTENSIONS = new Set([".mp4", ".m4v"]);
const NATIVE_WEBM_EXTENSIONS = new Set([".webm"]);
const SAFE_MP4_AUDIO_CODECS = new Set(["aac", "mp3", "opus", "flac", "mp4a"]);
const SAFE_WEBM_VIDEO_CODECS = new Set(["vp8", "vp9", "av1"]);
const SAFE_WEBM_AUDIO_CODECS = new Set(["opus", "vorbis"]);

let activeTranscodes = 0;
const waitQueue: Array<() => void> = [];

async function acquireTranscodeSlot(): Promise<void> {
  if (activeTranscodes < MAX_CONCURRENT_TRANSCODES) {
    activeTranscodes++;
    return;
  }
  await new Promise<void>((resolve) => waitQueue.push(resolve));
  activeTranscodes++;
}

function releaseTranscodeSlot(): void {
  activeTranscodes = Math.max(0, activeTranscodes - 1);
  const next = waitQueue.shift();
  if (next) next();
}

export class VideoTranscodeService {
  private static pendingTranscodes = new Map<string, Promise<string | null>>();

  public static getCachePath(mediaId: string): string {
    const p1 = mediaId.substring(0, 2) || "00";
    const p2 = mediaId.substring(2, 4) || "00";
    return join(VIDEO_CACHE_DIR, p1, p2, `${mediaId}.mp4`);
  }

  /**
   * Determines whether a video file can be played reliably across modern browsers
   * (Chrome, Firefox, Safari) without transcoding.
   */
  public static isBrowserCompatibleVideo(params: {
    filePath: string;
    videoCodec?: string | null;
    audioCodec?: string | null;
    pixFmt?: string | null;
  }): boolean {
    const ext = extname(params.filePath).toLowerCase();
    const vCodec = params.videoCodec?.toLowerCase() ?? null;
    const aCodec = params.audioCodec?.toLowerCase() ?? null;
    const pixFmt = params.pixFmt?.toLowerCase() ?? null;

    // Non-8-bit pixel formats (e.g. 10-bit HEVC or Hi10P) frequently fail hardware/software decode in browsers
    if (pixFmt && (pixFmt.includes("10") || pixFmt.includes("12"))) {
      return false;
    }

    if (NATIVE_WEBM_EXTENSIONS.has(ext)) {
      if (vCodec && !SAFE_WEBM_VIDEO_CODECS.has(vCodec)) return false;
      if (aCodec && !SAFE_WEBM_AUDIO_CODECS.has(aCodec)) return false;
      return true;
    }

    if (NATIVE_MP4_EXTENSIONS.has(ext)) {
      if (!vCodec) return false;
      if (vCodec !== "h264") return false;
      if (aCodec && !SAFE_MP4_AUDIO_CODECS.has(aCodec)) return false;
      return true;
    }

    // Containers like .mkv, .avi, .mov (often ProRes/HEVC), .wmv, .flv, .mts, .ts, .3gp -> transcode for universal web playback
    return false;
  }

  public static parseStoredVideoProbe(metadataJson: string | null): VideoProbeMetadata | null {
    if (!metadataJson) return null;
    try {
      const parsed = JSON.parse(metadataJson) as Record<string, unknown>;
      if (
        typeof parsed.videoCodec === "undefined" &&
        typeof parsed.audioCodec === "undefined" &&
        typeof parsed.pixFmt === "undefined"
      ) {
        return null;
      }
      return {
        durationSeconds:
          typeof parsed.durationSeconds === "number" ? parsed.durationSeconds : null,
        width: typeof parsed.width === "number" ? parsed.width : null,
        height: typeof parsed.height === "number" ? parsed.height : null,
        videoCodec: typeof parsed.videoCodec === "string" ? parsed.videoCodec : null,
        audioCodec: typeof parsed.audioCodec === "string" ? parsed.audioCodec : null,
        pixFmt: typeof parsed.pixFmt === "string" ? parsed.pixFmt : null,
        formatName: typeof parsed.formatName === "string" ? parsed.formatName : null,
        creationTime: null,
      };
    } catch {
      return null;
    }
  }

  /**
   * Returns a cached browser-compatible H.264/AAC MP4 preview path on disk,
   * transcoding via FFmpeg with in-flight deduplication and concurrency bounds if needed.
   */
  public static async getOrTranscode(
    mediaId: string,
    sourcePath: string
  ): Promise<string | null> {
    const cachePath = this.getCachePath(mediaId);

    if (existsSync(cachePath)) {
      try {
        const [cacheStat, srcStat] = await Promise.all([stat(cachePath), stat(sourcePath)]);
        if (cacheStat.size > 0 && cacheStat.mtimeMs >= srcStat.mtimeMs) {
          return cachePath;
        }
      } catch {
        // regenerate below if stat failed
      }
    }

    const inFlight = this.pendingTranscodes.get(mediaId);
    if (inFlight) {
      return inFlight;
    }

    const job = this.transcodeToMp4(mediaId, sourcePath, cachePath).finally(() => {
      this.pendingTranscodes.delete(mediaId);
    });
    this.pendingTranscodes.set(mediaId, job);
    return job;
  }

  private static async transcodeToMp4(
    mediaId: string,
    sourcePath: string,
    cachePath: string
  ): Promise<string | null> {
    const ffmpegPath = VideoThumbnailService.getFfmpegPath();
    if (!ffmpegPath || !existsSync(sourcePath)) {
      return null;
    }

    mkdirSync(dirname(cachePath), { recursive: true });
    const tempPath = `${cachePath}.${process.pid}.${Date.now()}.tmp.mp4`;

    await acquireTranscodeSlot();
    try {
      log.info({ mediaId, sourcePath }, "Transcoding non-H.264 video for web playback");
      const startTime = Date.now();

      const ok = await new Promise<boolean>((resolve) => {
        const args = [
          "-y",
          "-i",
          sourcePath,
          "-map",
          "0:v:0",
          "-map",
          "0:a:0?",
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "23",
          "-pix_fmt",
          "yuv420p",
          "-vf",
          "scale='min(1920,iw)':-2",
          "-c:a",
          "aac",
          "-b:a",
          "128k",
          "-ac",
          "2",
          "-movflags",
          "+faststart",
          tempPath,
        ];

        const child = spawn(ffmpegPath, args, {
          stdio: ["ignore", "ignore", "pipe"],
        });

        let stderr = "";
        child.stderr.on("data", (chunk: Buffer) => {
          stderr = (stderr + chunk.toString()).slice(-1500);
        });

        child.on("error", (err) => {
          log.warn({ mediaId, err: err.message }, "FFmpeg process failed to start");
          resolve(false);
        });

        child.on("close", (code) => {
          if (code === 0) {
            resolve(true);
          } else {
            log.warn({ mediaId, code, stderr }, "FFmpeg transcode exited with non-zero code");
            resolve(false);
          }
        });
      });

      if (!ok || !existsSync(tempPath)) {
        await unlink(tempPath).catch(() => {});
        return null;
      }

      await rename(tempPath, cachePath);
      log.info(
        { mediaId, elapsedMs: Date.now() - startTime },
        "Video proxy H.264 MP4 ready"
      );
      return cachePath;
    } finally {
      releaseTranscodeSlot();
      await unlink(tempPath).catch(() => {});
    }
  }

  public static async deleteCachedVideo(mediaId: string): Promise<void> {
    const cachePath = this.getCachePath(mediaId);
    if (!existsSync(cachePath)) return;
    await unlink(cachePath).catch(() => {});
  }
}
