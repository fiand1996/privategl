import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Request, Response } from "express";
import { extractClientIp } from "./auth-crypto.helper.js";

let cachedMobileOidcTemplate: string | null = null;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function loadMobileOidcTemplate(): string {
  if (cachedMobileOidcTemplate) return cachedMobileOidcTemplate;

  const candidates = [
    resolve(import.meta.dirname, "mobile-oidc-result.html"),
    resolve(
      import.meta.dirname,
      "../../../../../src/features/auth/helper/mobile-oidc-result.html"
    ),
    resolve(process.cwd(), "src/features/auth/helper/mobile-oidc-result.html"),
    resolve(
      process.cwd(),
      "apps/api/src/features/auth/helper/mobile-oidc-result.html"
    ),
  ];

  const htmlPath = candidates.find((candidate) => existsSync(candidate));
  if (!htmlPath) {
    throw new Error(
      "Mobile OIDC result template (mobile-oidc-result.html) not found"
    );
  }

  cachedMobileOidcTemplate = readFileSync(htmlPath, "utf8");
  return cachedMobileOidcTemplate;
}

export function getClientMeta(req: Request): {
  userAgent: string | null;
  ipAddress: string | null;
} {
  return {
    userAgent: req.header("user-agent") ?? null,
    ipAddress: extractClientIp(req),
  };
}

export function isMobileTokenClient(req: Request): boolean {
  return req.header("x-client-type")?.trim().toLowerCase() === "mobile";
}

export function resolveMobileOidcUserAgent(userAgent?: string | null): string {
  const ua = userAgent ?? "";
  const osTag = /iPhone|iPad|iPod|\biOS\b/i.test(ua)
    ? "iOS"
    : /Android/i.test(ua)
      ? "Android"
      : "Mobile";
  return `PrivateGL-Mobile/1.0 (${osTag})`;
}

export function renderMobileOidcResultHtml(
  payload: Record<string, unknown>
): string {
  const serialized = JSON.stringify(payload).replace(/</g, "\\u003c");
  const errorMsg = typeof payload.error === "string" ? payload.error : "";
  const title = payload.success ? "Sign-in complete" : "Sign-in failed";
  const detail = payload.success
    ? "Returning to PrivateGL..."
    : escapeHtml(errorMsg || "OIDC authentication failed");

  return loadMobileOidcTemplate()
    .replaceAll("{{TITLE}}", () => title)
    .replaceAll("{{DETAIL}}", () => detail)
    .replaceAll("{{PAYLOAD_JSON}}", () => serialized);
}

export function sendMobileOidcResult(
  res: Response,
  payload: Record<string, unknown>
): void {
  res
    .status(200)
    .type("html")
    .set("Cache-Control", "no-store")
    .send(renderMobileOidcResultHtml(payload));
}
