import pino, { Logger as PinoLogger } from "pino";
import { Writable } from "node:stream";

export interface SystemLogEntry {
  id: string;
  timestamp: string;
  level: "trace" | "debug" | "info" | "warn" | "error" | "fatal";
  module?: string;
  message: string;
  context?: Record<string, unknown>;
}

export type LogListener = (entry: SystemLogEntry) => void;

class LogRingBuffer {
  private buffer: SystemLogEntry[] = [];
  private readonly maxSize: number;
  private listeners: Set<LogListener> = new Set();
  private counter = 0;

  constructor(maxSize = 1000) {
    this.maxSize = maxSize;
  }

  add(entry: Omit<SystemLogEntry, "id">): SystemLogEntry {
    this.counter = (this.counter + 1) % 1_000_000;
    const fullEntry: SystemLogEntry = {
      ...entry,
      id: `${Date.now()}-${this.counter}`,
    };

    if (this.buffer.length >= this.maxSize) {
      this.buffer.shift();
    }
    this.buffer.push(fullEntry);

    for (const listener of this.listeners) {
      try {
        listener(fullEntry);
      } catch {
        // ignore listener errors
      }
    }

    return fullEntry;
  }

  getEntries(options?: {
    level?: string;
    search?: string;
    module?: string;
    limit?: number;
  }): SystemLogEntry[] {
    let result = this.buffer;

    if (options?.level && options.level !== "all") {
      result = result.filter((e) => e.level === options.level);
    }

    if (options?.module) {
      const modLower = options.module.toLowerCase();
      result = result.filter(
        (e) => e.module && e.module.toLowerCase().includes(modLower),
      );
    }

    if (options?.search) {
      const searchLower = options.search.toLowerCase();
      result = result.filter(
        (e) =>
          e.message.toLowerCase().includes(searchLower) ||
          (e.module && e.module.toLowerCase().includes(searchLower)),
      );
    }

    const limit = options?.limit ?? 200;
    return result.slice(-limit);
  }

  clear() {
    this.buffer = [];
  }

  subscribe(listener: LogListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export const logBuffer = new LogRingBuffer(1000);

const levelMap: Record<number, SystemLogEntry["level"]> = {
  10: "trace",
  20: "debug",
  30: "info",
  40: "warn",
  50: "error",
  60: "fatal",
};

// Stream that intercepts structured logs and stores them in ring-buffer for UI
const memoryStream = new Writable({
  write(chunk, _encoding, callback) {
    try {
      const line = chunk.toString().trim();
      if (!line) return callback();
      const parsed = JSON.parse(line);

      const levelNum = parsed.level as number;
      const level = levelMap[levelNum] || "info";
      const message = parsed.msg || "";
      const moduleName = parsed.module as string | undefined;

      const {
        level: _l,
        time: _t,
        pid: _p,
        hostname: _h,
        msg: _m,
        module: _mod,
        ...context
      } = parsed;

      logBuffer.add({
        timestamp: new Date(parsed.time || Date.now()).toISOString(),
        level,
        module: moduleName,
        message,
        context: Object.keys(context).length > 0 ? context : undefined,
      });
    } catch {
      // ignore parse errors
    }
    callback();
  },
});

const isDev = process.env.NODE_ENV !== "production";
const logLevel = process.env.LOG_LEVEL || (isDev ? "info" : "info");

// Multi-destination stream: console (pretty in dev) + memory ring buffer for UI
let prettyStream: unknown;
if (isDev) {
  try {
    const { default: pretty } = await import("pino-pretty");
    prettyStream = pretty({
      colorize: true,
      translateTime: "HH:MM:ss.l",
      ignore: "pid,hostname,module",
      singleLine: true,
      messageFormat: (log, messageKey) => {
        const mod = log.module ? `\x1b[36m[${log.module}]\x1b[0m ` : "";
        const msg = (log[messageKey] as string) || "";
        return `${mod}${msg}`;
      },
    });
  } catch {
    prettyStream = process.stdout;
  }
} else {
  prettyStream = process.stdout;
}

const streams = [
  { stream: prettyStream as Writable },
  { stream: memoryStream },
];

export const logger: PinoLogger = pino(
  {
    level: logLevel,
    timestamp: pino.stdTimeFunctions.isoTime,
  },
  pino.multistream(streams),
);

/**
 * Creates a scoped logger for a specific module or component.
 */
export function createScopedLogger(moduleName: string, extra?: Record<string, unknown>): PinoLogger {
  return logger.child({ module: moduleName, ...extra });
}
