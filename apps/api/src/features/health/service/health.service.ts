import { CONFIG } from "../../../common/config/index.js";
import { sqlite } from "../../../common/db/index.js";
import { getRedisConnection } from "../../../common/queue/index.js";
import type { HealthCheckResult, ServiceHealthStatus } from "@repo/contracts";

export class HealthService {
  private static startTime = Date.now();

  private static formatBytes(bytes: number): string {
    const units = ["B", "KB", "MB", "GB"];
    let size = bytes;
    let unitIndex = 0;
    while (size >= 1024 && unitIndex < units.length - 1) {
      size /= 1024;
      unitIndex++;
    }
    return `${size.toFixed(2)} ${units[unitIndex]}`;
  }

  private static formatUptime(seconds: number): string {
    const d = Math.floor(seconds / 86400);
    const h = Math.floor((seconds % 86400) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);

    const parts: string[] = [];
    if (d > 0) parts.push(`${d}d`);
    if (h > 0) parts.push(`${h}h`);
    if (m > 0) parts.push(`${m}m`);
    parts.push(`${s}s`);
    return parts.join(" ");
  }

  static async check(): Promise<HealthCheckResult> {
    const uptimeSeconds = Math.floor((Date.now() - this.startTime) / 1000);
    const mem = process.memoryUsage();

    // 1. Check Database
    const dbStatus: ServiceHealthStatus = { status: "up" };
    const dbStart = performance.now();
    try {
      sqlite.prepare("SELECT 1 AS ping").get();
      dbStatus.responseTimeMs = Math.round(performance.now() - dbStart);
    } catch (err: unknown) {
      dbStatus.status = "down";
      dbStatus.message = err instanceof Error ? err.message : "Database error";
    }

    // 2. Check Redis
    const redisStatus: ServiceHealthStatus = { status: "up" };
    const redisStart = performance.now();
    try {
      const redis = getRedisConnection();
      await redis.ping();
      redisStatus.responseTimeMs = Math.round(performance.now() - redisStart);
    } catch (err: unknown) {
      redisStatus.status = "down";
      redisStatus.message = err instanceof Error ? err.message : "Redis connection error";
    }

    const isDegraded = dbStatus.status !== "up" || redisStatus.status !== "up";

    return {
      status: isDegraded ? "degraded" : "ok",
      version: CONFIG.APP_VERSION,
      uptime: {
        seconds: uptimeSeconds,
        formatted: this.formatUptime(uptimeSeconds),
      },
      timestamp: new Date().toISOString(),
      memory: {
        rss: this.formatBytes(mem.rss),
        heapTotal: this.formatBytes(mem.heapTotal),
        heapUsed: this.formatBytes(mem.heapUsed),
      },
      services: {
        database: dbStatus,
        redis: redisStatus,
      },
    };
  }
}
