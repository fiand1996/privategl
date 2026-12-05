import crypto from "node:crypto";
import type { Request, Response } from "express";
import { CONFIG } from "../../../common/config/index.js";
import {
  decryptSecret as decryptSharedSecret,
  encryptSecret as encryptSharedSecret,
} from "../../../common/utils/secret.helper.js";

export const REFRESH_COOKIE_NAME = "privategl_refresh";

const LEGACY_AUTH_SECRET_KEY = crypto
  .createHash("sha256")
  .update(`privategl-secret-key:${CONFIG.JWT_SECRET}`)
  .digest();

export function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function encryptSecret(plaintext: string): string {
  return encryptSharedSecret(plaintext);
}

export function decryptSecret(payload: string): string {
  if (payload.startsWith("v1:")) {
    const decrypted = decryptSharedSecret(payload);
    if (decrypted === null) {
      throw new Error("Failed to decrypt stored secret");
    }
    return decrypted;
  }

  // Legacy fallback for early dev auth secrets before unifying with common secret.helper
  const parts = payload.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted secret format");
  }
  const [ivPart, tagPart, dataPart] = parts;
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    LEGACY_AUTH_SECRET_KEY,
    Buffer.from(ivPart, "base64url")
  );
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataPart, "base64url")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const result: Record<string, string> = {};
  for (const part of header.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const rawVal = part.slice(eqIndex + 1).trim();
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

export function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const forwardedProto = req.header("x-forwarded-proto");
  if (forwardedProto) {
    return forwardedProto.split(",")[0]?.trim().toLowerCase() === "https";
  }
  return false;
}

export function setRefreshCookie(
  req: Request,
  res: Response,
  refreshToken: string,
  expiresAt: Date
): void {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(req),
    path: `${CONFIG.API_PREFIX}/auth`,
    expires: expiresAt,
  });
}

export function clearRefreshCookie(req: Request, res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(req),
    path: `${CONFIG.API_PREFIX}/auth`,
  });
}

export function extractClientIp(req: Request): string | null {
  const forwarded = req.header("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.ip || req.socket.remoteAddress || null;
}

export function formatDeviceLabel(userAgent?: string | null): string {
  if (!userAgent) return "Unknown Device";

  let os = "";
  if (/iPhone|iPad|iPod|\biOS\b/i.test(userAgent)) os = "iOS";
  else if (/Android/i.test(userAgent)) os = "Android";
  else if (/Mac OS X|Macintosh|macOS/i.test(userAgent)) os = "macOS";
  else if (/Windows/i.test(userAgent)) os = "Windows";
  else if (/Linux/i.test(userAgent)) os = "Linux";

  if (/PrivateGL-Mobile/i.test(userAgent)) {
    return os ? `PrivateGL App on ${os}` : "PrivateGL App";
  }
  if (/^Dart\//i.test(userAgent)) {
    return os ? `PrivateGL App on ${os}` : "PrivateGL App (Mobile)";
  }

  let browser = "Browser";
  if (/Edg\//i.test(userAgent)) browser = "Edge";
  else if (/OPR\/|Opera/i.test(userAgent)) browser = "Opera";
  else if (/Firefox\//i.test(userAgent)) browser = "Firefox";
  else if (/Chrome\/|CriOS\//i.test(userAgent)) browser = "Chrome";
  else if (/Safari\//i.test(userAgent)) browser = "Safari";
  else if (/curl/i.test(userAgent)) browser = "cURL";

  return os ? `${browser} on ${os}` : browser;
}
