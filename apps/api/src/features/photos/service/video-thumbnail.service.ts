import { spawnSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { CONFIG } from "../../../common/config/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";

const log = createScopedLogger("VideoThumbnailService");

export interface VideoProbeMetadata {
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  pixFmt: string | null;
  formatName: string | null;
  creationTime: Date | null;
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  pix_fmt?: string;
  width?: number;
  height?: number;
  duration?: string;
  tags?: Record<string, string | undefined>;
  side_data_list?: Array<{ rotation?: number | string }>;
}

interface FfprobeOutput {
  format?: {
    duration?: string;
    format_name?: string;
    tags?: Record<string, string | undefined>;
  };
  streams?: FfprobeStream[];
}

/**
 * Dedicated service to handle video frame extraction and FFprobe inspection:
 * - Checks custom binary paths from ENV / CONFIG (FFMPEG_PATH / FFPROBE_PATH)
 * - Checks system PATH (/usr/bin/ffmpeg, /usr/local/bin/ffmpeg, etc.)
 * - Extracts representative frames & stream codec/duration metadata
 */
export class VideoThumbnailService {
  private static resolvedFfmpegPath: string | null | undefined = undefined;
  private static resolvedFfprobePath: string | null | undefined = undefined;

  public static getFfmpegPath(): string | null {
    if (typeof this.resolvedFfmpegPath !== "undefined") {
      return this.resolvedFfmpegPath;
    }

    if (CONFIG.FFMPEG_PATH && existsSync(CONFIG.FFMPEG_PATH)) {
      log.info({ path: CONFIG.FFMPEG_PATH }, "Using custom FFMPEG binary from CONFIG/ENV");
      this.resolvedFfmpegPath = CONFIG.FFMPEG_PATH;
      return this.resolvedFfmpegPath;
    }

    const commonPaths = [
      "/usr/local/bin/ffmpeg",
      "/usr/bin/ffmpeg",
      "/bin/ffmpeg",
      "/opt/homebrew/bin/ffmpeg",
    ];

    for (const p of commonPaths) {
      if (existsSync(p)) {
        this.resolvedFfmpegPath = p;
        return this.resolvedFfmpegPath;
      }
    }

    try {
      const isWin = process.platform === "win32";
      const cmd = isWin ? "where" : "which";
      const result = spawnSync(cmd, ["ffmpeg"], { encoding: "utf-8" });
      if (result.status === 0 && result.stdout) {
        const found = result.stdout.trim().split("\n")[0].trim();
        if (found && existsSync(found)) {
          this.resolvedFfmpegPath = found;
          return this.resolvedFfmpegPath;
        }
      }
    } catch (err) {
      log.debug({ err }, "Could not resolve ffmpeg from system PATH");
    }

    log.warn("FFmpeg binary not found on system. Video thumbnails will be unavailable.");
    this.resolvedFfmpegPath = null;
    return null;
  }

  public static getFfprobePath(): string | null {
    if (typeof this.resolvedFfprobePath !== "undefined") {
      return this.resolvedFfprobePath;
    }

    const envProbe = process.env.FFPROBE_PATH;
    if (envProbe && existsSync(envProbe)) {
      this.resolvedFfprobePath = envProbe;
      return this.resolvedFfprobePath;
    }

    const ffmpegPath = this.getFfmpegPath();
    if (ffmpegPath) {
      const probeSibling = join(
        dirname(ffmpegPath),
        process.platform === "win32" ? "ffprobe.exe" : "ffprobe"
      );
      if (existsSync(probeSibling)) {
        this.resolvedFfprobePath = probeSibling;
        return this.resolvedFfprobePath;
      }
    }

    const commonPaths = [
      "/usr/local/bin/ffprobe",
      "/usr/bin/ffprobe",
      "/bin/ffprobe",
      "/opt/homebrew/bin/ffprobe",
    ];
    for (const p of commonPaths) {
      if (existsSync(p)) {
        this.resolvedFfprobePath = p;
        return this.resolvedFfprobePath;
      }
    }

    try {
      const isWin = process.platform === "win32";
      const cmd = isWin ? "where" : "which";
      const result = spawnSync(cmd, ["ffprobe"], { encoding: "utf-8" });
      if (result.status === 0 && result.stdout) {
        const found = result.stdout.trim().split("\n")[0].trim();
        if (found && existsSync(found)) {
          this.resolvedFfprobePath = found;
          return this.resolvedFfprobePath;
        }
      }
    } catch {
      // ignore missing ffprobe
    }

    this.resolvedFfprobePath = null;
    return null;
  }

  public static isAvailable(): boolean {
    return this.getFfmpegPath() !== null;
  }

  /**
   * Probes video duration, dimensions (rotation-aware), video/audio codecs,
   * pixel format, and creation timestamp with a strict timeout.
   */
  public static async probeVideo(
    videoPath: string,
    timeoutMs = 5000
  ): Promise<VideoProbeMetadata | null> {
    const ffprobePath = this.getFfprobePath();
    if (!ffprobePath) {
      return null;
    }

    return new Promise((resolve) => {
      const args = [
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        videoPath,
      ];

      const child = spawn(ffprobePath, args, {
        stdio: ["ignore", "pipe", "ignore"],
      });

      const chunks: Buffer[] = [];
      let settled = false;

      const finish = (val: VideoProbeMetadata | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(val);
      };

      const timer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
        finish(null);
      }, timeoutMs);

      child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
      child.on("error", () => finish(null));
      child.on("close", (code) => {
        if (code !== 0 || chunks.length === 0) {
          finish(null);
          return;
        }
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString("utf-8")) as FfprobeOutput;
          const videoStream = parsed.streams?.find((s) => s.codec_type === "video");
          const audioStream = parsed.streams?.find((s) => s.codec_type === "audio");

          const rawDuration = videoStream?.duration ?? parsed.format?.duration;
          const durNum = rawDuration ? Number(rawDuration) : NaN;
          const durationSeconds =
            Number.isFinite(durNum) && durNum > 0 ? Number(durNum.toFixed(2)) : null;

          let width =
            typeof videoStream?.width === "number" && videoStream.width > 0
              ? videoStream.width
              : null;
          let height =
            typeof videoStream?.height === "number" && videoStream.height > 0
              ? videoStream.height
              : null;

          const sideRot = videoStream?.side_data_list?.find(
            (d) => typeof d.rotation !== "undefined"
          )?.rotation;
          const tagRot = videoStream?.tags?.rotate;
          const rotDeg = Math.abs(Number(sideRot ?? tagRot ?? 0)) % 360;
          if ((rotDeg === 90 || rotDeg === 270) && width && height) {
            const tmp = width;
            width = height;
            height = tmp;
          }

          const rawDate =
            videoStream?.tags?.creation_time ?? parsed.format?.tags?.creation_time;
          let creationTime: Date | null = null;
          if (rawDate) {
            const d = new Date(rawDate);
            if (!Number.isNaN(d.getTime()) && d.getFullYear() > 1970) {
              creationTime = d;
            }
          }

          finish({
            durationSeconds,
            width,
            height,
            videoCodec: videoStream?.codec_name?.toLowerCase() ?? null,
            audioCodec: audioStream?.codec_name?.toLowerCase() ?? null,
            pixFmt: videoStream?.pix_fmt?.toLowerCase() ?? null,
            formatName: parsed.format?.format_name?.toLowerCase() ?? null,
            creationTime,
          });
        } catch {
          finish(null);
        }
      });
    });
  }

  private static runFfmpegExtractFrame(
    ffmpegPath: string,
    videoPath: string,
    timestampSeconds: number,
    timeoutMs: number
  ): Promise<Buffer | null> {
    return new Promise((resolve) => {
      const args = [
        "-ss",
        String(timestampSeconds),
        "-i",
        videoPath,
        "-vframes",
        "1",
        "-f",
        "image2pipe",
        "-vcodec",
        "png",
        "-",
      ];

      const child = spawn(ffmpegPath, args, {
        stdio: ["ignore", "pipe", "pipe"],
      });

      const stdoutChunks: Buffer[] = [];
      let stderrOutput = "";
      let settled = false;

      const finish = (val: Buffer | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(val);
      };

      const timer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
        log.warn({ videoPath, timestampSeconds, timeoutMs }, "FFmpeg frame extraction timed out");
        finish(null);
      }, timeoutMs);

      child.stdout.on("data", (chunk: Buffer) => {
        stdoutChunks.push(chunk);
      });

      child.stderr.on("data", (chunk: Buffer) => {
        stderrOutput += chunk.toString();
      });

      child.on("error", (err) => {
        log.warn({ videoPath, err: err.message }, "FFmpeg process error during frame extraction");
        finish(null);
      });

      child.on("close", (code) => {
        if (code === 0 && stdoutChunks.length > 0) {
          finish(Buffer.concat(stdoutChunks));
        } else {
          log.debug(
            { videoPath, timestampSeconds, code, stderr: stderrOutput.slice(-300) },
            "FFmpeg failed to extract frame"
          );
          finish(null);
        }
      });
    });
  }

  /**
   * Extracts a single frame at the specified timestamp (default: 1.0s, falling back to 0s for <1s clips).
   * Enforces a strict process timeout so corrupt videos cannot stall workers.
   */
  public static async extractFrameBuffer(
    videoPath: string,
    timestampSeconds = 1.0,
    timeoutMs = 15000
  ): Promise<Buffer | null> {
    const ffmpegPath = this.getFfmpegPath();
    if (!ffmpegPath) {
      return null;
    }

    const buf = await this.runFfmpegExtractFrame(ffmpegPath, videoPath, timestampSeconds, timeoutMs);
    if (buf) {
      return buf;
    }

    if (timestampSeconds > 0) {
      return this.runFfmpegExtractFrame(ffmpegPath, videoPath, 0, timeoutMs);
    }

    return null;
  }
}
