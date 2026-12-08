import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

function readEnv(key: string): string | undefined {
  const raw = process.env[key];
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    const inner = trimmed.slice(1, -1).trim();
    return inner || undefined;
  }
  return trimmed;
}

function readBooleanEnv(key: string, defaultValue: boolean): boolean {
  const raw = readEnv(key)?.toLowerCase();
  if (!raw) return defaultValue;
  if (raw === "true" || raw === "1") return true;
  if (raw === "false" || raw === "0") return false;
  return defaultValue;
}

function loadLocalEnvFile(): void {
  if (typeof process.loadEnvFile !== "function") return;

  const isProd = process.env.NODE_ENV === "production";
  const candidates = isProd
    ? [resolve(process.cwd(), ".env"), "/app/.env", "/app/data/.env"]
    : [
        resolve(process.cwd(), ".env"),
        resolve(import.meta.dirname, "../../../.env"),
        resolve(import.meta.dirname, "../../../../.env"),
        resolve(import.meta.dirname, "../../../../../../.env"),
      ];

  for (const envPath of candidates) {
    if (!existsSync(envPath)) continue;
    try {
      process.loadEnvFile(envPath);
      return;
    } catch {
      // try next candidate
    }
  }
}

loadLocalEnvFile();

function resolvePackageVersion(): string {
  const envVersion = readEnv("APP_VERSION");
  if (envVersion) return envVersion;

  const candidates = [
    resolve(process.cwd(), "package.json"),
    resolve(import.meta.dirname, "../../../package.json"),
    resolve(import.meta.dirname, "../../../../package.json"),
  ];

  for (const pkgPath of candidates) {
    try {
      if (!existsSync(pkgPath)) continue;
      const parsed = JSON.parse(readFileSync(pkgPath, "utf8")) as {
        version?: unknown;
      };
      if (typeof parsed.version === "string" && parsed.version.trim()) {
        return parsed.version.trim();
      }
    } catch {
      // try next candidate
    }
  }

  return "0.0.0";
}

export function redactUrlCredentials(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.password) parsed.password = "***";
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

const rawPort = readEnv("PORT");
const parsedPort = rawPort ? Number(rawPort) : 3312;
const rawMlConcurrency = readEnv("ML_WORKER_CONCURRENCY");
const parsedMlConcurrency = rawMlConcurrency ? Number(rawMlConcurrency) : 2;
const rawMlBatchDelay = readEnv("ML_BATCH_DELAY_MS");
const parsedMlBatchDelay = rawMlBatchDelay ? Number(rawMlBatchDelay) : 0;
const rawMlBatchScale = readEnv("ML_BATCH_SCALE");
const parsedMlBatchScale = rawMlBatchScale ? Number(rawMlBatchScale) : 1;
const rawMlIndexWaveSize = readEnv("ML_INDEX_WAVE_SIZE");
const parsedMlIndexWaveSize = rawMlIndexWaveSize ? Number(rawMlIndexWaveSize) : 1000;
const rawMlOfflineRecoveryTimeout = readEnv("ML_OFFLINE_RECOVERY_TIMEOUT_MS");
const parsedMlOfflineRecoveryTimeout =
  rawMlOfflineRecoveryTimeout !== undefined
    ? Number(rawMlOfflineRecoveryTimeout)
    : 600_000;
const nodeEnv = readEnv("NODE_ENV") ?? "development";

export const CONFIG = {
  NODE_ENV: nodeEnv,
  APP_VERSION: resolvePackageVersion(),
  API_VERSION: 1,
  MIN_MOBILE_VERSION: "0.2.0",
  PORT: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3312,
  DATABASE_URL: readEnv("DATABASE_URL") ?? "./data/app.db",
  JWT_SECRET:
    readEnv("JWT_SECRET") ??
    readEnv("AUTH_SECRET") ??
    "dev_secret_jwt_change_in_production_key_12345",
  REDIS_URL: readEnv("REDIS_URL") ?? "redis://127.0.0.1:6379",
  REDIS_FAMILY: readEnv("REDIS_FAMILY") ? Number(readEnv("REDIS_FAMILY")) : 4,
  BULLMQ_PREFIX:
    readEnv("BULLMQ_PREFIX") ??
    (nodeEnv === "production" ? "bull" : "bull-dev"),
  ML_WORKER_CONCURRENCY:
    Number.isFinite(parsedMlConcurrency) && parsedMlConcurrency >= 1
      ? Math.min(8, Math.floor(parsedMlConcurrency))
      : 2,
  ML_BATCH_DELAY_MS:
    Number.isFinite(parsedMlBatchDelay) && parsedMlBatchDelay > 0
      ? Math.min(10_000, Math.floor(parsedMlBatchDelay))
      : 0,
  ML_BATCH_SCALE:
    Number.isFinite(parsedMlBatchScale) && parsedMlBatchScale > 0
      ? Math.max(0.25, Math.min(2, parsedMlBatchScale))
      : 1,
  ML_INDEX_WAVE_SIZE:
    Number.isFinite(parsedMlIndexWaveSize) && parsedMlIndexWaveSize > 0
      ? Math.max(100, Math.min(5000, Math.floor(parsedMlIndexWaveSize)))
      : 1000,
  ML_OFFLINE_RECOVERY_TIMEOUT_MS:
    Number.isFinite(parsedMlOfflineRecoveryTimeout) && parsedMlOfflineRecoveryTimeout >= 0
      ? Math.min(3_600_000, Math.floor(parsedMlOfflineRecoveryTimeout))
      : 600_000,
  CORS_ORIGIN: readEnv("CORS_ORIGIN") ?? "*",
  API_PREFIX: "/api/v1",
  ENABLE_SWAGGER: readBooleanEnv("ENABLE_SWAGGER", nodeEnv !== "production"),
  FFMPEG_PATH: readEnv("FFMPEG_PATH"),
  ML_SERVICE_URL: (
    readEnv("ML_SERVICE_URL") ?? "http://127.0.0.1:8000"
  ).replace(/\/+$/, ""),
  ML_SHARED_SECRET: readEnv("ML_SHARED_SECRET") ?? "",
  ML_TEXT_FALLBACK_URL: (readEnv("ML_TEXT_FALLBACK_URL") ?? "").replace(
    /\/+$/,
    ""
  ),
  ML_TEXT_FALLBACK_SECRET:
    readEnv("ML_TEXT_FALLBACK_SECRET") ?? readEnv("ML_SHARED_SECRET") ?? "",
  GITHUB_REPO: readEnv("GITHUB_REPO") ?? "fiand1996/privategl",
};

export function resolveDataRootDir(): string {
  const explicit = readEnv("DATA_DIR");
  if (explicit) return resolve(explicit);
  if (CONFIG.DATABASE_URL !== ":memory:") {
    return dirname(resolve(CONFIG.DATABASE_URL));
  }
  return resolve(process.cwd(), "data");
}

export function resolveDataDir(relPath: string): string {
  const normalized = relPath.replace(/^data(?:[\\/]+|$)/, "");
  return normalized ? resolve(resolveDataRootDir(), normalized) : resolveDataRootDir();
}
