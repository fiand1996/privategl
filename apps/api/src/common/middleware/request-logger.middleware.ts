import type { Request, Response, NextFunction } from "express";
import { createScopedLogger } from "../logger/index.js";

const log = createScopedLogger("HTTP");

export function requestLogger(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const start = Date.now();
  const { method, originalUrl, ip } = req;

  res.on("finish", () => {
    const duration = Date.now() - start;
    const statusCode = res.statusCode;

    const logData = {
      method,
      url: originalUrl,
      status: statusCode,
      durationMs: duration,
      ip: ip || req.socket.remoteAddress,
    };

    if (statusCode >= 500) {
      log.error(logData, `${method} ${originalUrl} -> ${statusCode} (${duration}ms)`);
    } else if (statusCode >= 400) {
      log.warn(logData, `${method} ${originalUrl} -> ${statusCode} (${duration}ms)`);
    } else {
      log.info(logData, `${method} ${originalUrl} -> ${statusCode} (${duration}ms)`);
    }
  });

  next();
}
