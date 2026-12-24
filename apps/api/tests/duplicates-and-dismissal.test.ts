import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";
import {
  type BackfillHashesResult,
  type BackfillPerceptualHashesResult,
  type DismissDuplicateGroupResponse,
  type DuplicatesResponse,
  type PixelDuplicatesResponse,
} from "@repo/contracts";

const tempRoot = mkdtempSync(join(tmpdir(), "privategl-duplicates-"));
const dbPath = join(tempRoot, "data", "app.db");
const libRoot = join(tempRoot, "lib");

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = dbPath;
process.env.REDIS_URL = "redis://127.0.0.1:6399";
process.env.ENABLE_SWAGGER = "false";
process.env.JWT_SECRET = "test_secret_duplicates_1234567890";

/**
 * Generates a richly structured synthetic RGB image (high DCT variance so it is
 * never rejected by the flat-image sentinel).
 */
function buildStructuredImageRaw(width: number, height: number, variant: "sceneA" | "sceneB"): Buffer {
  const buf = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 3;
      if (variant === "sceneA") {
        // Strong left-to-right sky/ground split + diagonal sun & contrasting blocks
        const isTop = y < height * 0.45;
        const block = ((Math.floor(x / 20) + Math.floor(y / 20)) % 2) === 0;
        const r = isTop ? (x * 2) % 255 : block ? 40 : 210;
        const g = isTop ? 120 + Math.floor((y / height) * 120) : (x + y) % 180;
        const b = isTop ? 235 - Math.floor((x / width) * 140) : block ? 190 : 30;
        buf[idx] = r;
        buf[idx + 1] = g;
        buf[idx + 2] = b;
      } else {
        // Completely different radial rings + inverted luminance layout
        const cx = x - width / 2;
        const cy = y - height / 2;
        const dist = Math.sqrt(cx * cx + cy * cy);
        const ring = Math.floor(dist / 12) % 2 === 0;
        buf[idx] = ring ? 245 : 15;
        buf[idx + 1] = ring ? 20 : 230;
        buf[idx + 2] = y > height / 2 ? 220 : 25;
      }
    }
  }
  return buf;
}

describeDuplicatesSuite();

function describeDuplicatesSuite(): void {
  let serverUrl = "";
  let stopServer: (() => Promise<void>) | null = null;
  let closeQueues: (() => Promise<void>) | null = null;

  let token = "";
  let spaceId = "";
  let libraryId = "";

  let sqlite: typeof import("../src/common/db/index.js").sqlite;
  let ScannerService: typeof import("../src/features/libraries/service/scanner.service.js").ScannerService;
  let ExploreRollupService: typeof import("../src/features/explore/service/explore-rollup.service.js").ExploreRollupService;
  let getRedisConnection: typeof import("../src/common/queue/index.js").getRedisConnection;

  async function apiJson<T>(
    path: string,
    init: RequestInit = {}
  ): Promise<{ status: number; body: { success?: boolean; data?: T; error?: { message?: string } } }> {
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (spaceId) headers.set("X-Space-Id", spaceId);
    if (init.body && typeof init.body === "string" && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const res = await fetch(`${serverUrl}${path}`, { ...init, headers });
    const text = await res.text();
    return {
      status: res.status,
      body: text ? (JSON.parse(text) as { success?: boolean; data?: T }) : {},
    };
  }

  before(async () => {
    mkdirSync(join(tempRoot, "data"), { recursive: true });
    mkdirSync(libRoot, { recursive: true });

    const sceneA = buildStructuredImageRaw(160, 120, "sceneA");
    const sceneB = buildStructuredImageRaw(160, 120, "sceneB");

    // 1. High-res PNG of sceneA + exact byte-for-byte copy
    const masterPng = join(libRoot, "sceneA_master.png");
    await sharp(sceneA, { raw: { width: 160, height: 120, channels: 3 } })
      .png()
      .toFile(masterPng);
    copyFileSync(masterPng, join(libRoot, "sceneA_exact_copy.png"));

    // 2. Re-encoded JPEG copy of sceneA (different bytes & SHA-256, visually identical)
    await sharp(sceneA, { raw: { width: 160, height: 120, channels: 3 } })
      .jpeg({ quality: 92 })
      .toFile(join(libRoot, "sceneA_reencoded.jpg"));

    // 3. Visually unrelated sceneB
    await sharp(sceneB, { raw: { width: 160, height: 120, channels: 3 } })
      .png()
      .toFile(join(libRoot, "sceneB_distinct.png"));

    const dbMod = await import("../src/common/db/index.js");
    sqlite = dbMod.sqlite;
    dbMod.runMigrations();

    const { SearchIndexService } = await import(
      "../src/features/photos/service/search-index.service.js"
    );
    SearchIndexService.ensureFtsSchema();

    ScannerService = (await import("../src/features/libraries/service/scanner.service.js"))
      .ScannerService;
    ExploreRollupService = (
      await import("../src/features/explore/service/explore-rollup.service.js")
    ).ExploreRollupService;

    const queueMod = await import("../src/common/queue/index.js");
    getRedisConnection = queueMod.getRedisConnection;
    getRedisConnection().on("error", () => {});
    closeQueues = async () => {
      await Promise.allSettled([queueMod.thumbnailQueue.close(), queueMod.mlQueue.close()]);
    };

    const { default: app } = await import("../src/app.js");
    const httpServer = await new Promise<import("node:http").Server>((resolveListen) => {
      const srv = app.listen(0, "127.0.0.1", () => resolveListen(srv));
    });
    const addr = httpServer.address() as AddressInfo;
    serverUrl = `http://127.0.0.1:${addr.port}/api/v1`;
    stopServer = () =>
      new Promise<void>((resolveClose) => {
        httpServer.closeAllConnections?.();
        httpServer.close(() => resolveClose());
      });

    const reg = await apiJson<{ token: string }>("/auth/register", {
      method: "POST",
      body: JSON.stringify({
        username: "dup_owner",
        email: "dup@example.com",
        password: "dup_password_123",
      }),
    });
    assert.equal(reg.status, 201);
    token = reg.body.data!.token;

    const spaces = await apiJson<Array<{ id: string }>>("/spaces");
    spaceId = spaces.body.data![0]!.id;

    const libRes = await apiJson<{ id: string }>("/libraries", {
      method: "POST",
      body: JSON.stringify({ name: "Duplicates Lib", path: libRoot }),
    });
    assert.equal(libRes.status, 201);
    libraryId = libRes.body.data!.id;
    await ScannerService.scanLibrary(libraryId);
  });

  after(async () => {
    await ExploreRollupService?.shutdown();
    if (stopServer) await stopServer();
    if (closeQueues) await closeQueues();
    getRedisConnection?.().disconnect();
    sqlite?.close();
    rmSync(tempRoot, { recursive: true, force: true });
  });

  test("Detects exact SHA-256 duplicates separately from pixel-identical re-encodes, and respects group dismissal", async () => {
    // 1. Backfill SHA-256 exact hashes & verify exact duplicate group
    const hashBackfill = await apiJson<BackfillHashesResult>(
      "/explore/duplicates/backfill-hashes",
      { method: "POST" }
    );
    assert.equal(hashBackfill.status, 200);
    assert.equal(hashBackfill.body.data!.errorsCount, 0);

    const exactRes = await apiJson<DuplicatesResponse>("/explore/duplicates");
    assert.equal(exactRes.status, 200);
    assert.equal(exactRes.body.data!.totalGroups, 1);
    const exactFilenames = exactRes.body.data!.groups[0]!.items
      .map((i) => i.filename)
      .sort();
    assert.deepEqual(exactFilenames, ["sceneA_exact_copy.png", "sceneA_master.png"]);
    assert.ok(exactRes.body.data!.totalReclaimableBytes > 0);

    // 2. Backfill perceptual hashes & verify Same Image (pixel-identical) detection
    const phashBackfill = await apiJson<BackfillPerceptualHashesResult>(
      "/explore/duplicates/backfill-perceptual-hashes",
      { method: "POST" }
    );
    assert.equal(phashBackfill.status, 200);
    assert.equal(phashBackfill.body.data!.errorsCount, 0);
    assert.equal(phashBackfill.body.data!.flatSkippedCount, 0);

    const pixelRes = await apiJson<PixelDuplicatesResponse>("/explore/pixel-duplicates");
    assert.equal(pixelRes.status, 200);
    assert.equal(pixelRes.body.data!.unhashedCount, 0);
    assert.equal(pixelRes.body.data!.totalGroups, 1, "PNG master and re-encoded JPEG must form 1 Same Image group");

    const pixelGroup = pixelRes.body.data!.groups[0]!;
    const pixelNames = pixelGroup.items.map((i) => i.filename);
    assert.equal(pixelGroup.count, 2);
    assert.ok(
      pixelNames.includes("sceneA_reencoded.jpg"),
      "Re-encoded JPEG must be matched against canonical PNG"
    );
    assert.ok(
      !pixelNames.includes("sceneB_distinct.png"),
      "Visually distinct image must never be grouped as Same Image"
    );

    // 3. Dismiss the Same Image group -> must disappear from pixel-duplicates while exact group remains untouched
    const dismissRes = await apiJson<DismissDuplicateGroupResponse>(
      "/explore/duplicates/dismiss",
      {
        method: "POST",
        body: JSON.stringify({ mediaIds: pixelGroup.items.map((i) => i.id) }),
      }
    );
    assert.equal(dismissRes.status, 200);
    assert.equal(dismissRes.body.data!.dismissedPairsCount, 1);

    const pixelAfterDismiss = await apiJson<PixelDuplicatesResponse>("/explore/pixel-duplicates");
    assert.equal(pixelAfterDismiss.status, 200);
    assert.equal(
      pixelAfterDismiss.body.data!.totalGroups,
      0,
      "Dismissed Same Image pair must not reappear"
    );

    const exactAfterDismiss = await apiJson<DuplicatesResponse>("/explore/duplicates");
    assert.equal(
      exactAfterDismiss.body.data!.totalGroups,
      1,
      "Exact duplicate group must remain intact after dismissing pixel duplicate pair"
    );
  });
}
