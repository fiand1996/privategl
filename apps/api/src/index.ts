import http from "node:http";
import { CONFIG, redactUrlCredentials } from "./common/config/index.js";
import app from "./app.js";
import { runMigrations, sqlite } from "./common/db/index.js";
import { SpaceService } from "./features/spaces/service/space.service.js";
import { SettingsService } from "./features/settings/service/settings.service.js";
import { PhotoService } from "./features/photos/service/photo.service.js";
import { GeocodingService } from "./features/photos/service/geocoding.service.js";
import { SearchIndexService } from "./features/photos/service/search-index.service.js";
import { ExploreRollupService } from "./features/explore/service/explore-rollup.service.js";
import { ScannerService } from "./features/libraries/service/scanner.service.js";
import { AutoScanService } from "./features/libraries/service/auto-scan.service.js";
import { startThumbnailWorker } from "./features/photos/workers/thumbnail.worker.js";
import { startMlWorker } from "./features/ml/workers/ml.worker.js";
import { getRedisConnection } from "./common/queue/index.js";
import { sseManager } from "./common/sse/sse-manager.js";
import { createScopedLogger } from "./common/logger/index.js";

const log = createScopedLogger("Bootstrap");

async function bootstrap() {
  const server = http.createServer(app);

  log.info(
    {
      nodeEnv: CONFIG.NODE_ENV,
      port: CONFIG.PORT,
      databaseUrl: CONFIG.DATABASE_URL,
      redisUrl: redactUrlCredentials(CONFIG.REDIS_URL),
      redisFamily: CONFIG.REDIS_FAMILY,
    },
    "Loaded runtime configuration"
  );

  // 1. Auto-apply database schema migrations & FTS5 search schema on boot
  runMigrations();
  SearchIndexService.ensureFtsSchema();

  // 2. Ensure existing users have default spaces (fresh DB waits for initial admin setup)
  SpaceService.ensureAllUsersHaveDefaultSpace();

  // 3. Load persisted worker settings & start BullMQ Queue Workers
  const bootSettings = await SettingsService.getSettings();
  let thumbnailWorker: ReturnType<typeof startThumbnailWorker> | null = null;
  let mlWorker: ReturnType<typeof startMlWorker> | null = null;
  try {
    thumbnailWorker = startThumbnailWorker(bootSettings.thumbnailConcurrency);
    mlWorker = startMlWorker();
    log.info(
      { thumbnailConcurrency: bootSettings.thumbnailConcurrency },
      "BullMQ workers started successfully"
    );
  } catch (err: unknown) {
    log.error({ err }, "Failed to initialize BullMQ workers (Redis might be offline)");
  }

  // 4. Start HTTP Server
  let trashPurgeTimer: ReturnType<typeof setInterval> | null = null;

  const runTrashPurgeCheck = async () => {
    try {
      const settings = await SettingsService.getSettings();
      if (settings.trashRetentionDays > 0) {
        await PhotoService.purgeExpiredTrash(settings.trashRetentionDays);
      }
    } catch (err) {
      log.warn({ err }, "Scheduled Trash auto-purge check failed");
    }
  };

  server.listen(CONFIG.PORT, () => {
    log.info(`API Server running at http://localhost:${CONFIG.PORT}${CONFIG.API_PREFIX}`);
    log.info(`Health check available at http://localhost:${CONFIG.PORT}${CONFIG.API_PREFIX}/health`);
    log.info(`Server-Sent Events at http://localhost:${CONFIG.PORT}${CONFIG.API_PREFIX}/events`);

    // Stagger background tasks cleanly after boot so initial page loads & healthchecks stay responsive
    void ScannerService.resumeInterruptedScans();

    setTimeout(() => {
      ExploreRollupService.scheduleStartupBackfill();
    }, 1000).unref();

    setTimeout(() => {
      void AutoScanService.start();
    }, 2000).unref();

    setTimeout(() => {
      void GeocodingService.backfillMissingPlaces().finally(() => {
        void SearchIndexService.ensureBackfilled();
      });
    }, 5000).unref();

    // Run Trash retention purge periodically every 6 hours (with initial run staggered 15s post-boot)
    setTimeout(() => {
      void runTrashPurgeCheck();
    }, 15_000).unref();
    trashPurgeTimer = setInterval(() => {
      void runTrashPurgeCheck();
    }, 6 * 60 * 60 * 1000);
    trashPurgeTimer.unref();
  });

  // Graceful Shutdown
  let isShuttingDown = false;
  const shutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    log.info({ signal }, "Shutting down gracefully...");
    if (trashPurgeTimer) {
      clearInterval(trashPurgeTimer);
      trashPurgeTimer = null;
    }
    AutoScanService.stop();
    sseManager.destroy();
    server.close(async () => {
      await ExploreRollupService.shutdown();
      if (thumbnailWorker) {
        await thumbnailWorker.close();
      }
      if (mlWorker) {
        await mlWorker.close();
      }
      try {
        const redis = getRedisConnection();
        await redis.quit();
      } catch {}
      sqlite.close();
      log.info("Server closed successfully");
      process.exit(0);
    });
    server.closeAllConnections?.();
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

process.on("unhandledRejection", (reason: unknown) => {
  log.error({ err: reason }, "Unhandled Promise Rejection");
});

bootstrap().catch((err) => {
  log.fatal({ err }, "Fatal startup error");
  process.exit(1);
});
