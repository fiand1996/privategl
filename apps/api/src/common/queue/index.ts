import { Redis } from "ioredis";
import { Queue } from "bullmq";
import { CONFIG, redactUrlCredentials } from "../config/index.js";
import { createScopedLogger } from "../logger/index.js";

const log = createScopedLogger("Queue");

let redisClient: Redis | null = null;

function resolveRedisFamily(): number {
  if (CONFIG.REDIS_URL.includes("[::") || CONFIG.REDIS_FAMILY === 6 || CONFIG.REDIS_FAMILY === 0) {
    return Number.isFinite(CONFIG.REDIS_FAMILY) ? CONFIG.REDIS_FAMILY : 0;
  }
  return 4;
}

export function getRedisConnection(): Redis {
  if (!redisClient) {
    const family = resolveRedisFamily();
    redisClient = new Redis(CONFIG.REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      lazyConnect: true,
      family,
      ...(CONFIG.NODE_ENV === "test" ? { retryStrategy: () => null } : {}),
    });

    redisClient.on("error", (err) => {
      log.error(
        {
          url: redactUrlCredentials(CONFIG.REDIS_URL),
          host: redisClient?.options.host,
          port: redisClient?.options.port,
          family,
          err: err.message,
        },
        "Redis connection error"
      );
    });

    redisClient.on("connect", () => {
      log.info(
        { url: redactUrlCredentials(CONFIG.REDIS_URL), family },
        "Connected successfully to Redis"
      );
    });
  }

  return redisClient;
}

const connection = getRedisConnection();

export const THUMBNAIL_PROCESSING_QUEUE = "thumbnail-processing-queue";
export const ML_PROCESSING_QUEUE = "ml-processing-queue";

export const thumbnailQueue = new Queue(THUMBNAIL_PROCESSING_QUEUE, {
  connection,
  prefix: CONFIG.BULLMQ_PREFIX,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 1000 },
    removeOnComplete: true,
    removeOnFail: 200,
  },
});

export const mlQueue = new Queue(ML_PROCESSING_QUEUE, {
  connection,
  prefix: CONFIG.BULLMQ_PREFIX,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: true,
    removeOnFail: 200,
  },
});
