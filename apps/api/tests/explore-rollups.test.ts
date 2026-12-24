import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";
import {
  DetectionSource,
  type ExploreDuplicatesSummaryResponse,
  type ExploreHighlightsResponse,
  type ExplorePeopleSummaryResponse,
  type GearStatsSummary,
  type PaginatedItemsResponse,
  type PersonRecord,
  type TagRecord,
} from "@repo/contracts";

const tempRoot = mkdtempSync(join(tmpdir(), "privategl-explore-rollups-"));
const dbPath = join(tempRoot, "data", "app.db");
const libRoot = join(tempRoot, "lib");

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = dbPath;
process.env.REDIS_URL = "redis://127.0.0.1:6399";
process.env.ENABLE_SWAGGER = "false";
process.env.JWT_SECRET = "test_secret_explore_rollups_1234567890";

async function createSamplePng(
  destPath: string,
  rgb: { r: number; g: number; b: number },
  size = 48
): Promise<void> {
  mkdirSync(resolve(destPath, ".."), { recursive: true });
  await sharp({
    create: { width: size, height: size, channels: 3, background: rgb },
  })
    .png()
    .toFile(destPath);
}

describeExploreRollupsSuite();

function describeExploreRollupsSuite(): void {
  let serverUrl = "";
  let stopServer: (() => Promise<void>) | null = null;
  let closeQueues: (() => Promise<void>) | null = null;

  let token = "";
  let spaceId = "";
  let libraryId = "";

  let sqlite: typeof import("../src/common/db/index.js").sqlite;
  let db: typeof import("../src/common/db/index.js").db;
  let eq: typeof import("drizzle-orm").eq;
  let mediaItems: typeof import("../src/features/photos/schema/photo.schema.js").mediaItems;
  let mediaFaces: typeof import("../src/features/people/schema/people.schema.js").mediaFaces;
  let ScannerService: typeof import("../src/features/libraries/service/scanner.service.js").ScannerService;
  let ExploreRollupService: typeof import("../src/features/explore/service/explore-rollup.service.js").ExploreRollupService;
  let computeRollupDomainsOnDb: typeof import("../src/features/explore/helper/explore-rollup.compute.js").computeRollupDomainsOnDb;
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
    await createSamplePng(join(libRoot, "p1.png"), { r: 220, g: 50, b: 50 });
    await createSamplePng(join(libRoot, "p2.png"), { r: 50, g: 220, b: 50 });
    await createSamplePng(join(libRoot, "p3.png"), { r: 50, g: 50, b: 220 });
    await createSamplePng(join(libRoot, "p4.png"), { r: 220, g: 220, b: 50 });

    const dbMod = await import("../src/common/db/index.js");
    sqlite = dbMod.sqlite;
    db = dbMod.db;
    dbMod.runMigrations();

    const { SearchIndexService } = await import(
      "../src/features/photos/service/search-index.service.js"
    );
    SearchIndexService.ensureFtsSchema();

    eq = (await import("drizzle-orm")).eq;
    mediaItems = (await import("../src/features/photos/schema/photo.schema.js")).mediaItems;
    mediaFaces = (await import("../src/features/people/schema/people.schema.js")).mediaFaces;
    ScannerService = (await import("../src/features/libraries/service/scanner.service.js"))
      .ScannerService;
    ExploreRollupService = (
      await import("../src/features/explore/service/explore-rollup.service.js")
    ).ExploreRollupService;
    computeRollupDomainsOnDb = (
      await import("../src/features/explore/helper/explore-rollup.compute.js")
    ).computeRollupDomainsOnDb;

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
        username: "rollup_owner",
        email: "rollup@example.com",
        password: "rollup_password_123",
      }),
    });
    assert.equal(reg.status, 201);
    token = reg.body.data!.token;

    const spaces = await apiJson<Array<{ id: string }>>("/spaces");
    spaceId = spaces.body.data![0]!.id;

    const libRes = await apiJson<{ id: string }>("/libraries", {
      method: "POST",
      body: JSON.stringify({ name: "Rollup Lib", path: libRoot }),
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

  test("Materialized WAL worker rollups match live computation and track archive, trash, tags, gear, and people accurately", async () => {
    const timeline = await apiJson<{
      groups: Array<{ items: Array<{ id: string; filename: string }> }>;
    }>("/photos/timeline?limit=20");
    assert.equal(timeline.status, 200);
    const allTimelineItems = timeline.body.data!.groups.flatMap((g) => g.items);
    const byName = new Map(allTimelineItems.map((m) => [m.filename, m.id]));
    const p1 = byName.get("p1.png")!;
    const p2 = byName.get("p2.png")!;
    const p3 = byName.get("p3.png")!;
    const p4 = byName.get("p4.png")!;
    assert.ok(p1 && p2 && p3 && p4);

    // Seed camera/lens gear + duplicate hashes (p1 & p2 share exact hash) + OCR text
    db.update(mediaItems)
      .set({
        cameraMake: "Fujifilm",
        cameraModel: "X-T5",
        lensModel: "XF 35mm f/1.4",
        hash: "deadbeef_same_hash_01",
        ocrText: "Invoice #2026-01",
      })
      .where(eq(mediaItems.id, p1))
      .run();

    db.update(mediaItems)
      .set({
        cameraMake: "Fujifilm",
        cameraModel: "X-T5",
        lensModel: "XF 35mm f/1.4",
        hash: "deadbeef_same_hash_01",
      })
      .where(eq(mediaItems.id, p2))
      .run();

    db.update(mediaItems)
      .set({
        cameraMake: "Sony",
        cameraModel: "A7 IV",
        lensModel: "FE 50mm f/1.2",
        hash: "unique_hash_p3",
      })
      .where(eq(mediaItems.id, p3))
      .run();

    db.update(mediaItems)
      .set({
        cameraMake: "Sony",
        cameraModel: "A7 IV",
        hash: "unique_hash_p4",
      })
      .where(eq(mediaItems.id, p4))
      .run();

    // Mark p1 favorite & 5-star; p3 4-star
    assert.equal(
      (
        await apiJson(`/photos/${p1}`, {
          method: "PATCH",
          body: JSON.stringify({ isFavorite: true, rating: 5 }),
        })
      ).status,
      200
    );
    assert.equal(
      (
        await apiJson(`/photos/${p3}`, {
          method: "PATCH",
          body: JSON.stringify({ rating: 4 }),
        })
      ).status,
      200
    );

    // Create a tag attached to p1, p2, p3
    const tagRes = await apiJson<TagRecord>("/tags", {
      method: "POST",
      body: JSON.stringify({ name: "travel" }),
    });
    assert.equal(tagRes.status, 201);
    const tagId = tagRes.body.data!.id;
    assert.equal(
      (
        await apiJson("/photos/bulk", {
          method: "POST",
          body: JSON.stringify({ ids: [p1, p2, p3], tagsToAdd: [tagId] }),
        })
      ).status,
      200
    );

    // Create a Person with 2 assigned faces (p1, p3) and 1 unassigned ML face (p4)
    const personRes = await apiJson<PersonRecord>("/people", {
      method: "POST",
      body: JSON.stringify({ name: "Budi" }),
    });
    assert.equal(personRes.status, 201);
    const personId = personRes.body.data!.id;

    assert.equal(
      (
        await apiJson(`/people/media/${p1}/faces`, {
          method: "POST",
          body: JSON.stringify({ personId }),
        })
      ).status,
      201
    );
    assert.equal(
      (
        await apiJson(`/people/media/${p3}/faces`, {
          method: "POST",
          body: JSON.stringify({ personId }),
        })
      ).status,
      201
    );
    db.insert(mediaFaces)
      .values({
        id: randomUUID(),
        mediaId: p4,
        personId: null,
        confidence: 0.96,
        detectionSource: DetectionSource.ML,
      })
      .run();

    // Archive p3 & Trash p4 -> only p1 and p2 remain active!
    assert.equal(
      (
        await apiJson(`/photos/${p3}`, {
          method: "PATCH",
          body: JSON.stringify({ isArchived: true }),
        })
      ).status,
      200
    );
    assert.equal(
      (
        await apiJson(`/photos/${p4}`, {
          method: "PATCH",
          body: JSON.stringify({ isTrashed: true }),
        })
      ).status,
      200
    );

    // 1. Rebuild all domains via the WAL read worker and verify persisted snapshot
    await ExploreRollupService.rebuildNow(spaceId);
    const snapshot = ExploreRollupService.readSnapshot(spaceId);
    assert.ok(snapshot, "Snapshot row must exist after rebuildNow");
    assert.equal(snapshot.dirtyDomains.size, 0, "All domains should be clean after rebuildNow");

    // 2. Oracle check: materialized HTTP responses must exactly equal fresh live compute
    const live = computeRollupDomainsOnDb(sqlite, spaceId, [
      "highlights",
      "duplicates",
      "gear",
      "tags",
      "people",
    ]);

    const highlightsRes = await apiJson<ExploreHighlightsResponse>("/explore/highlights");
    assert.equal(highlightsRes.status, 200);
    assert.deepEqual(highlightsRes.body.data, live.highlights);
    assert.equal(highlightsRes.body.data!.totalPhotos, 2, "Only active photos (p1, p2) counted");
    assert.equal(highlightsRes.body.data!.totalFavorites, 1);
    assert.equal(highlightsRes.body.data!.totalWithOcr, 1);

    const dupSummaryRes = await apiJson<ExploreDuplicatesSummaryResponse>(
      "/explore/duplicates/summary"
    );
    assert.equal(dupSummaryRes.status, 200);
    assert.deepEqual(dupSummaryRes.body.data, live.duplicates);
    assert.equal(dupSummaryRes.body.data!.duplicateGroupsCount, 1);
    assert.ok(dupSummaryRes.body.data!.duplicateReclaimableBytes > 0);

    const gearRes = await apiJson<GearStatsSummary>("/explore/gear");
    assert.equal(gearRes.status, 200);
    assert.deepEqual(gearRes.body.data, live.gear);
    // Archived Sony p3 and trashed Sony p4 must NOT appear in active gear stats
    assert.equal(gearRes.body.data!.cameras.length, 1);
    assert.equal(gearRes.body.data!.cameras[0]!.camera, "X-T5");
    assert.equal(gearRes.body.data!.cameras[0]!.count, 2);

    const peopleSummaryRes = await apiJson<ExplorePeopleSummaryResponse>("/explore/people-summary");
    assert.equal(peopleSummaryRes.status, 200);
    assert.equal(peopleSummaryRes.body.data!.totalPeopleCount, 1);
    assert.equal(
      peopleSummaryRes.body.data!.unassignedFacesCount,
      0,
      "Unassigned face on trashed p4 must not be counted"
    );
    assert.equal(
      peopleSummaryRes.body.data!.topPeople[0]!.mediaCount,
      1,
      "Budi should count only active p1, excluding archived p3"
    );

    const tagsListRes = await apiJson<PaginatedItemsResponse<TagRecord>>("/tags?page=1&limit=20");
    assert.equal(tagsListRes.status, 200);
    const travelTag = tagsListRes.body.data!.items.find((t) => t.id === tagId);
    assert.ok(travelTag);
    assert.equal(
      travelTag.mediaCount,
      2,
      "Tag activeMediaCount must include p1 & p2 and exclude archived p3"
    );

    // 3. Restore p4 from Trash & permanently delete p2 -> counts must update cleanly
    assert.equal(
      (
        await apiJson(`/photos/${p4}`, {
          method: "PATCH",
          body: JSON.stringify({ isTrashed: false }),
        })
      ).status,
      200
    );
    assert.equal(
      (
        await apiJson("/photos/delete", {
          method: "POST",
          body: JSON.stringify({ ids: [p2] }),
        })
      ).status,
      200
    );

    await ExploreRollupService.rebuildNow(spaceId);

    const highlightsAfter = await apiJson<ExploreHighlightsResponse>("/explore/highlights");
    assert.equal(highlightsAfter.body.data!.totalPhotos, 2, "Now active: p1 and restored p4");

    const dupAfter = await apiJson<ExploreDuplicatesSummaryResponse>("/explore/duplicates/summary");
    assert.equal(dupAfter.body.data!.duplicateGroupsCount, 0, "Duplicate pair resolved after deleting p2");

    const peopleAfter = await apiJson<ExplorePeopleSummaryResponse>("/explore/people-summary");
    assert.equal(
      peopleAfter.body.data!.unassignedFacesCount,
      1,
      "Unassigned face on restored p4 must now appear"
    );

    const tagsAfter = await apiJson<PaginatedItemsResponse<TagRecord>>("/tags?page=1&limit=20");
    assert.equal(
      tagsAfter.body.data!.items.find((t) => t.id === tagId)?.mediaCount,
      1,
      "Tag activeMediaCount must drop to 1 after deleting p2"
    );
  });
}
