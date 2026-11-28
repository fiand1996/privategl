import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import express, { Router } from "express";
import { getAbsoluteFSPath } from "swagger-ui-dist";
import { buildOpenApiSpec } from "./spec.js";

let cachedSwaggerHtml: string | null = null;

function resolveSwaggerHtml(): string {
  if (cachedSwaggerHtml) return cachedSwaggerHtml;

  const candidates = [
    resolve(import.meta.dirname, "swagger.html"),
    resolve(import.meta.dirname, "../../../src/common/openapi/swagger.html"),
    resolve(process.cwd(), "src/common/openapi/swagger.html"),
    resolve(process.cwd(), "apps/api/src/common/openapi/swagger.html"),
  ];

  const htmlPath = candidates.find((p) => existsSync(p));
  if (!htmlPath) {
    throw new Error("Swagger UI HTML template (swagger.html) not found");
  }

  cachedSwaggerHtml = readFileSync(htmlPath, "utf8");
  return cachedSwaggerHtml;
}

export const openApiRouter: Router = Router();

openApiRouter.get("/openapi.json", (_req, res) => {
  res.json(buildOpenApiSpec());
});

openApiRouter.get("/docs", (req, res) => {
  const pathname = req.originalUrl.split("?")[0] ?? "";
  if (!pathname.endsWith("/")) {
    return res.redirect(301, `${req.baseUrl}/docs/`);
  }
  return res.type("html").send(resolveSwaggerHtml());
});

openApiRouter.use(
  "/docs",
  express.static(getAbsoluteFSPath(), {
    index: false,
  }),
);
