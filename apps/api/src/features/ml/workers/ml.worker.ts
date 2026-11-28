import { Worker, Job, DelayedError } from "bullmq";
import { ML_PROCESSING_QUEUE, mlQueue, getRedisConnection } from "../../../common/queue/index.js";
import { CONFIG } from "../../../common/config/index.js";
import { MlEnqueueItem, MlService } from "../service/ml.service.js";
import { MlClientService } from "../service/ml-client.service.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { yieldToEventLoop } from "../../../common/utils/async.utils.js";

const log = createScopedLogger("MlWorker");
const OFFLINE_RECOVERY_INTERVAL_MS = 15_000;

export interface MlBatchJobData {
  spaceId: string;
  items: MlEnqueueItem[];
}

let offlineRecoveryTimer: ReturnType<typeof setInterval> | null = null;
let autoPausedForOffline = false;

export function cancelMlOfflineRecovery(): void {
  autoPausedForOffline = false;
  if (offlineRecoveryTimer) {
    clearInterval(offlineRecoveryTimer);
    offlineRecoveryTimer = null;
  }
}

function scheduleOfflineRecovery(): void {
  autoPausedForOffline = true;
  if (offlineRecoveryTimer) return;

  offlineRecoveryTimer = setInterval(() => {
    if (!autoPausedForOffline) {
      cancelMlOfflineRecovery();
      return;
    }

    void (async () => {
      try {
        const health = await MlClientService.health(true);
        if (!health.online) return;

        cancelMlOfflineRecovery();
        if (await mlQueue.isPaused()) {
          await mlQueue.resume();
          log.info("ML service is back online; automatically resumed ml-processing-queue");
        }
      } catch {
        // Keep waiting until next health check
      }
    })();
  }, OFFLINE_RECOVERY_INTERVAL_MS);
  offlineRecoveryTimer.unref();
}

export function startMlWorker(): Worker<MlBatchJobData> {
  const connection = getRedisConnection();

  const worker = new Worker<MlBatchJobData>(
    ML_PROCESSING_QUEUE,
    async (job: Job<MlBatchJobData>, token?: string) => {
      const { spaceId, items } = job.data;
      if (!items || items.length === 0) return;

      const maxAttempts = job.opts.attempts || 3;
      const currentAttempt = job.attemptsMade + 1;

      try {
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
          // Pause queue and schedule automatic resume once ML service health recovers
          try {
            if (!(await mlQueue.isPaused())) {
              await mlQueue.pause();
              log.warn(
                "ML service appears offline; paused ml-processing-queue until it recovers"
              );
            }
          } catch {}
          scheduleOfflineRecovery();

          // Re-delay the active batch without consuming retry attempts so no items are dropped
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
          "ML worker batch failed"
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
