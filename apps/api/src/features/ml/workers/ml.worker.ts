import { Worker, Job, DelayedError } from "bullmq";
import { ML_PROCESSING_QUEUE, mlQueue, getRedisConnection } from "../../../common/queue/index.js";
import { CONFIG } from "../../../common/config/index.js";
import { MlEnqueueItem, MlService } from "../service/ml.service.js";
import { MlClientService } from "../service/ml-client.service.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { yieldToEventLoop } from "../../../common/utils/async.utils.js";

const log = createScopedLogger("MlWorker");
const OFFLINE_RECOVERY_INTERVAL_MS = 15_000;

export const ML_CONTINUE_WAVE_JOB = "ml-space-continue";

export interface MlWaveCursors {
  /**
   * undefined = start from beginning (if module is enabled)
   * string    = resume strictly after this mediaItems.id (id > cursor)
   * null      = module exhausted for this run (do not query again)
   */
  semantic?: string | null;
  faces?: string | null;
  ocr?: string | null;
  illustration?: string | null;
  autoTags?: string | null;
}

export interface MlContinueWaveJobData {
  spaceId: string;
  runId: string;
  wave: number;
  waveSize: number;
  cursors: MlWaveCursors;
}

export interface MlBatchJobData {
  spaceId: string;
  items: MlEnqueueItem[];
  runId?: string;
}

export type MlWorkerJobData = MlBatchJobData | MlContinueWaveJobData;

let offlineRecoveryTimer: ReturnType<typeof setInterval> | null = null;
let autoPausedForOffline = false;
let manuallyPaused = false;
let offlineRecoveryStartedAt: number | null = null;
let recoveryCheckInFlight = false;

export function cancelMlOfflineRecovery(): void {
  autoPausedForOffline = false;
  offlineRecoveryStartedAt = null;
  recoveryCheckInFlight = false;
  if (offlineRecoveryTimer) {
    clearInterval(offlineRecoveryTimer);
    offlineRecoveryTimer = null;
  }
}

export function setMlQueueManuallyPaused(paused: boolean): void {
  manuallyPaused = paused;
  if (paused) {
    cancelMlOfflineRecovery();
  }
}

export function isMlOfflineRecoveryActive(): boolean {
  return autoPausedForOffline && offlineRecoveryTimer !== null;
}

export function scheduleMlOfflineRecovery(
  intervalMs = OFFLINE_RECOVERY_INTERVAL_MS
): boolean {
  if (manuallyPaused) {
    cancelMlOfflineRecovery();
    return false;
  }

  const timeoutMs = CONFIG.ML_OFFLINE_RECOVERY_TIMEOUT_MS;
  if (timeoutMs <= 0) {
    cancelMlOfflineRecovery();
    log.info(
      "ML offline auto-recovery polling disabled (ML_OFFLINE_RECOVERY_TIMEOUT_MS=0); queue remains paused until resumed manually"
    );
    return false;
  }

  autoPausedForOffline = true;
  if (offlineRecoveryStartedAt === null) {
    offlineRecoveryStartedAt = Date.now();
  }
  if (offlineRecoveryTimer) return true;

  const runRecoveryCheck = async () => {
    if (!autoPausedForOffline) {
      cancelMlOfflineRecovery();
      return;
    }

    const elapsedMs =
      offlineRecoveryStartedAt !== null
        ? Date.now() - offlineRecoveryStartedAt
        : 0;
    if (elapsedMs >= CONFIG.ML_OFFLINE_RECOVERY_TIMEOUT_MS) {
      cancelMlOfflineRecovery();
      log.warn(
        {
          timeoutMs: CONFIG.ML_OFFLINE_RECOVERY_TIMEOUT_MS,
          elapsedMs,
        },
        "ML service remained offline past recovery timeout; stopped auto-recovery polling (queue remains paused until resumed)"
      );
      return;
    }

    if (recoveryCheckInFlight) return;
    recoveryCheckInFlight = true;
    try {
      const health = await MlClientService.health(true);
      if (!health.online || !autoPausedForOffline) return;

      cancelMlOfflineRecovery();
      if (await mlQueue.isPaused()) {
        await mlQueue.resume();
        log.info("ML service is back online; automatically resumed ml-processing-queue");
      }
    } catch {
      // Keep waiting until next health check or timeout
    } finally {
      recoveryCheckInFlight = false;
    }
  };

  offlineRecoveryTimer = setInterval(() => {
    void runRecoveryCheck();
  }, intervalMs);
  offlineRecoveryTimer.unref();
  return true;
}

export function startMlWorker(): Worker<MlWorkerJobData> {
  const connection = getRedisConnection();

  const worker = new Worker<MlWorkerJobData>(
    ML_PROCESSING_QUEUE,
    async (job: Job<MlWorkerJobData>, token?: string) => {
      const maxAttempts = job.opts.attempts || 3;
      const currentAttempt = job.attemptsMade + 1;
      const spaceId = job.data?.spaceId;

      try {
        if (job.name === ML_CONTINUE_WAVE_JOB) {
          await MlService.continueSpacePendingWave(job.data as MlContinueWaveJobData);
          return;
        }

        const { items } = job.data as MlBatchJobData;
        if (!items || items.length === 0) return;

        if (job.name === "ml-face-batch") {
          await MlService.processFaceBatch(spaceId, items);
        } else if (job.name === "ml-ocr-batch") {
          await MlService.processOcrBatch(spaceId, items);
        } else if (job.name === "ml-illustration-tag-batch") {
          await MlService.processIllustrationTagBatch(spaceId, items);
        } else if (job.name === "ml-auto-tag-batch") {
          await MlService.processAutoTagBatch(spaceId, items);
        } else {
          await MlService.processEmbedBatch(spaceId, items);
        }

        if (CONFIG.ML_BATCH_DELAY_MS > 0) {
          await yieldToEventLoop(CONFIG.ML_BATCH_DELAY_MS);
        }
      } catch (err) {
        if (MlService.isOfflineError(err)) {
          // Pause queue and schedule bounded automatic resume once ML service health recovers
          try {
            if (!(await mlQueue.isPaused())) {
              await mlQueue.pause();
              log.warn(
                { recoveryTimeoutMs: CONFIG.ML_OFFLINE_RECOVERY_TIMEOUT_MS },
                "ML service appears offline; paused ml-processing-queue"
              );
            }
          } catch {}
          scheduleMlOfflineRecovery();

          // Re-delay the active job without consuming retry attempts so no items or cursors are dropped
          if (token) {
            try {
              await job.moveToDelayed(Date.now() + OFFLINE_RECOVERY_INTERVAL_MS, token);
              throw new DelayedError();
            } catch (delayErr) {
              if (delayErr instanceof DelayedError) throw delayErr;
            }
          }
          throw err;
        }
        log.warn(
          { spaceId, jobName: job.name, err, attempt: `${currentAttempt}/${maxAttempts}` },
          "ML worker job failed"
        );
        throw err;
      }
    },
    {
      connection,
      prefix: CONFIG.BULLMQ_PREFIX,
      concurrency: CONFIG.ML_WORKER_CONCURRENCY,
    }
  );

  worker.on("failed", (job, err) => {
    log.error(
      { jobId: job?.id, jobName: job?.name, err: err.message },
      "ML worker job failed permanently"
    );
  });

  worker.on("error", (err) => {
    log.warn({ err: err.message }, "ML worker connection error");
  });

  worker.on("closed", () => {
    cancelMlOfflineRecovery();
  });

  return worker;
}
