import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";
import {
  DetectionSource,
  MediaTagSource,
  type MediaTagSuggestionsResponse,
  type TagRecord,
  type TagSuggestionFeedbackResult,
  type TagSuggestionsResponse,
} from "@repo/contracts";

const tempRoot = mkdtempSync(join(tmpdir(), "privategl-tag-learning-"));
const dbPath = join(tempRoot, "data", "app.db");
const libRoot = join(tempRoot, "lib");

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = dbPath;
process.env.REDIS_URL = "redis://127.0.0.1:6399";
process.env.ENABLE_SWAGGER = "false";
process.env.JWT_SECRET = "test_secret_tag_learning_1234567890";

const EMB_DIMS = 64;
const MODEL_NAME = "siglip-test-64";

function unitVec(weights: Record<number, number>): Float32Array {
  const vec = new Float32Array(EMB_DIMS);
  let normSq = 0;
  for (const [axisStr, val] of Object.entries(weights)) {
    const axis = Number(axisStr);
    vec[axis] = val;
    normSq += val * val;
  }
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (let i = 0; i < EMB_DIMS; i++) vec[i] = vec[i]! / norm;
  }
  return vec;
}

function vecToBuf(vec: Float32Array): Buffer {
  return Buffer.from(vec.buffer, vec.byteOffset, vec.byteLength);
}

describeTagLearningSuite();

function describeTagLearningSuite(): void {
  let serverUrl = "";
  let stopServer: (() => Promise<void>) | null = null;
  let closeQueues: (() => Promise<void>) | null = null;

  let token = "";
  let spaceId = "";
  let mediaByName = new Map<string, string>();

  let sqlite: typeof import("../src/common/db/index.js").sqlite;
  let db: typeof import("../src/common/db/index.js").db;
  let mediaEmbeddings: typeof import("../src/features/ml/schema/ml.schema.js").mediaEmbeddings;
  let mediaTags: typeof import("../src/features/tags/schema/tag.schema.js").mediaTags;
  let mediaFaces: typeof import("../src/features/people/schema/people.schema.js").mediaFaces;
  let VectorSearchService: typeof import("../src/features/ml/service/vector-search.service.js").VectorSearchService;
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

  function seedEmbedding(filename: string, vec: Float32Array): string {
    const id = mediaByName.get(filename);
    assert.ok(id, `Missing scanned media ${filename}`);
    db.insert(mediaEmbeddings)
      .values({
        mediaId: id,
        spaceId,
        model: MODEL_NAME,
        dimensions: EMB_DIMS,
        vectorBlob: vecToBuf(vec),
      })
      .run();
    return id;
  }

  before(async () => {
    mkdirSync(join(tempRoot, "data"), { recursive: true });
    mkdirSync(libRoot, { recursive: true });

    // Create 24 photos (>= 20 so VectorSearchService activates Space-mean centering!)
    const filenames = [
      "sunset_1.png",
      "sunset_2.png",
      "sunset_3.png",
      "sunset_cand_1.png",
      "sunset_cand_2.png",
      "sunset_cand_3.png",
      "cat_1.png",
      "cat_2.png",
      "cat_3.png",
      "cat_4.png",
      "cat_target.png",
      ...Array.from({ length: 13 }, (_, i) => `misc_${String(i).padStart(2, "0")}.png`),
    ];

    for (let i = 0; i < filenames.length; i++) {
      await sharp({
        create: { width: 20, height: 20, channels: 3, background: { r: (i * 19) % 255, g: 100, b: 120 } },
      })
        .png()
        .toFile(join(libRoot, filenames[i]!));
    }

    const dbMod = await import("../src/common/db/index.js");
    sqlite = dbMod.sqlite;
    db = dbMod.db;
    dbMod.runMigrations();

    const { SearchIndexService } = await import(
      "../src/features/photos/service/search-index.service.js"
    );
    SearchIndexService.ensureFtsSchema();

    mediaEmbeddings = (await import("../src/features/ml/schema/ml.schema.js")).mediaEmbeddings;
    mediaTags = (await import("../src/features/tags/schema/tag.schema.js")).mediaTags;
    mediaFaces = (await import("../src/features/people/schema/people.schema.js")).mediaFaces;
    VectorSearchService = (await import("../src/features/ml/service/vector-search.service.js"))
      .VectorSearchService;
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
        username: "tag_owner",
        email: "tag@example.com",
        password: "tag_password_123",
      }),
    });
    assert.equal(reg.status, 201);
    token = reg.body.data!.token;

    const spaces = await apiJson<Array<{ id: string }>>("/spaces");
    spaceId = spaces.body.data![0]!.id;

    const libRes = await apiJson<{ id: string }>("/libraries", {
      method: "POST",
      body: JSON.stringify({ name: "Tags Lib", path: libRoot }),
    });
    assert.equal(libRes.status, 201);
    await ScannerService.scanLibrary(libRes.body.data!.id);

    const timeline = await apiJson<{
      groups: Array<{ items: Array<{ id: string; filename: string }> }>;
    }>("/photos/timeline?limit=50");
    assert.equal(timeline.status, 200);
    const allTimelineItems = timeline.body.data!.groups.flatMap((g) => g.items);
    mediaByName = new Map(allTimelineItems.map((m) => [m.filename, m.id]));
    assert.equal(mediaByName.size, 24);
  });

  after(async () => {
    await ExploreRollupService?.shutdown();
    if (stopServer) await stopServer();
    if (closeQueues) await closeQueues();
    getRedisConnection?.().disconnect();
    sqlite?.close();
    rmSync(tempRoot, { recursive: true, force: true });
  });

  test("Find More #tag respects minimum examples, Space-mean-centered similarity, accept, and reject memory", async () => {
    // Sunset cluster near axis 0 (+ small shared background bias on axis 63 to exercise mean-centering)
    const sunset1 = seedEmbedding("sunset_1.png", unitVec({ 0: 0.92, 1: 0.05, 63: 0.38 }));
    const sunset2 = seedEmbedding("sunset_2.png", unitVec({ 0: 0.93, 1: -0.04, 63: 0.36 }));
    const sunset3 = seedEmbedding("sunset_3.png", unitVec({ 0: 0.91, 2: 0.06, 63: 0.40 }));
    const sunsetCand1 = seedEmbedding("sunset_cand_1.png", unitVec({ 0: 0.92, 2: -0.03, 63: 0.38 }));
    const sunsetCand2 = seedEmbedding("sunset_cand_2.png", unitVec({ 0: 0.90, 3: 0.05, 63: 0.42 }));
    const sunsetCand3 = seedEmbedding("sunset_cand_3.png", unitVec({ 0: 0.91, 3: -0.05, 63: 0.41 }));

    // Cat cluster near axis 10
    const cat1 = seedEmbedding("cat_1.png", unitVec({ 10: 0.92, 11: 0.04, 63: 0.38 }));
    const cat2 = seedEmbedding("cat_2.png", unitVec({ 10: 0.93, 11: -0.04, 63: 0.36 }));
    const cat3 = seedEmbedding("cat_3.png", unitVec({ 10: 0.91, 12: 0.05, 63: 0.40 }));
    const cat4 = seedEmbedding("cat_4.png", unitVec({ 10: 0.92, 12: -0.05, 63: 0.39 }));
    const catTarget = seedEmbedding("cat_target.png", unitVec({ 10: 0.92, 13: 0.03, 63: 0.38 }));

    // 13 diverse orthogonal misc items on axes 20..32 (all sharing the axis-63 bias)
    for (let i = 0; i < 13; i++) {
      seedEmbedding(
        `misc_${String(i).padStart(2, "0")}.png`,
        unitVec({ [20 + i]: 0.92, 63: 0.39 })
      );
    }
    VectorSearchService.invalidateSpace(spaceId);

    // Create #sunset tag
    const sunsetTagRes = await apiJson<TagRecord>("/tags", {
      method: "POST",
      body: JSON.stringify({ name: "sunset" }),
    });
    assert.equal(sunsetTagRes.status, 201);
    const sunsetTagId = sunsetTagRes.body.data!.id;

    // 1. With only 2 positive examples (< 3), Find More must return empty suggestions
    db.insert(mediaTags)
      .values([
        { mediaId: sunset1, tagId: sunsetTagId, source: MediaTagSource.MANUAL },
        { mediaId: sunset2, tagId: sunsetTagId, source: MediaTagSource.MANUAL },
      ])
      .run();

    const tooFew = await apiJson<TagSuggestionsResponse>(`/tags/${sunsetTagId}/suggestions`);
    assert.equal(tooFew.status, 200);
    assert.equal(tooFew.body.data!.positiveExampleCount, 2);
    assert.equal(tooFew.body.data!.minExamplesRequired, 3);
    assert.equal(tooFew.body.data!.items.length, 0);

    // 2. Add 3rd positive example -> Find More should surface the 3 untagged sunset candidates only
    db.insert(mediaTags)
      .values({ mediaId: sunset3, tagId: sunsetTagId, source: MediaTagSource.MANUAL })
      .run();

    const suggestions = await apiJson<TagSuggestionsResponse>(`/tags/${sunsetTagId}/suggestions`);
    assert.equal(suggestions.status, 200);
    assert.equal(suggestions.body.data!.positiveExampleCount, 3);
    const suggestedIds = suggestions.body.data!.items.map((item) => item.media.id).sort();
    assert.deepEqual(
      suggestedIds,
      [sunsetCand1, sunsetCand2, sunsetCand3].sort(),
      "Find More #sunset must return exactly the 3 visually matching sunset candidates"
    );

    // 3. Reject sunsetCand1 -> must disappear from suggestions and increment rejectedExampleCount
    const rejectRes = await apiJson<TagSuggestionFeedbackResult>(
      `/tags/${sunsetTagId}/suggestions/reject`,
      {
        method: "POST",
        body: JSON.stringify({ mediaIds: [sunsetCand1] }),
      }
    );
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.body.data!.affectedCount, 1);

    const afterReject = await apiJson<TagSuggestionsResponse>(`/tags/${sunsetTagId}/suggestions`);
    assert.equal(afterReject.status, 200);
    assert.equal(afterReject.body.data!.rejectedExampleCount, 1);
    const idsAfterReject = afterReject.body.data!.items.map((i) => i.media.id);
    assert.ok(!idsAfterReject.includes(sunsetCand1), "Rejected candidate must not reappear");

    // 4. Accept sunsetCand2 -> tagged with #sunset and excluded from future suggestions
    const acceptRes = await apiJson<TagSuggestionFeedbackResult>(
      `/tags/${sunsetTagId}/suggestions/accept`,
      {
        method: "POST",
        body: JSON.stringify({ mediaIds: [sunsetCand2] }),
      }
    );
    assert.equal(acceptRes.status, 200);
    assert.equal(acceptRes.body.data!.affectedCount, 1);

    const afterAccept = await apiJson<TagSuggestionsResponse>(`/tags/${sunsetTagId}/suggestions`);
    assert.equal(afterAccept.status, 200);
    assert.equal(afterAccept.body.data!.positiveExampleCount, 4);
    assert.ok(
      !afterAccept.body.data!.items.some((i) => i.media.id === sunsetCand2),
      "Accepted item is now already tagged and must not remain in suggestions"
    );

    // 5. Lightbox k-NN suggestions + rating:* & human contradiction guards on catTarget
    const createTag = async (name: string) => {
      const r = await apiJson<TagRecord>("/tags", {
        method: "POST",
        body: JSON.stringify({ name }),
      });
      assert.equal(r.status, 201);
      return r.body.data!.id;
    };

    const fluffyTagId = await createTag("fluffy");
    const ratingSafeTagId = await createTag("rating:safe");
    const noHumansTagId = await createTag("no humans");
    const weakAutoTagId = await createTag("rare-auto-tag");

    // Attach tags to the 4 close cat neighbors (cat1..cat4)
    db.insert(mediaTags)
      .values([
        // Strong manual tag on 3 of 4 neighbors -> MUST be suggested
        { mediaId: cat1, tagId: fluffyTagId, source: MediaTagSource.MANUAL },
        { mediaId: cat2, tagId: fluffyTagId, source: MediaTagSource.MANUAL },
        { mediaId: cat3, tagId: fluffyTagId, source: MediaTagSource.MANUAL },
        // Classifier-managed rating:* on ALL 4 neighbors -> MUST BE BLOCKED by rating:* guard
        { mediaId: cat1, tagId: ratingSafeTagId, source: MediaTagSource.ILLUSTRATION },
        { mediaId: cat2, tagId: ratingSafeTagId, source: MediaTagSource.ILLUSTRATION },
        { mediaId: cat3, tagId: ratingSafeTagId, source: MediaTagSource.ILLUSTRATION },
        { mediaId: cat4, tagId: ratingSafeTagId, source: MediaTagSource.ILLUSTRATION },
        // "no humans" on ALL 4 neighbors -> MUST BE BLOCKED because catTarget has a detected face
        { mediaId: cat1, tagId: noHumansTagId, source: MediaTagSource.MANUAL },
        { mediaId: cat2, tagId: noHumansTagId, source: MediaTagSource.MANUAL },
        { mediaId: cat3, tagId: noHumansTagId, source: MediaTagSource.MANUAL },
        { mediaId: cat4, tagId: noHumansTagId, source: MediaTagSource.MANUAL },
        // Auto tag present on only 1 neighbor -> MUST BE FILTERED OUT by minSupport / auto consensus
        { mediaId: cat1, tagId: weakAutoTagId, source: MediaTagSource.AUTO },
      ])
      .run();

    // Give catTarget a detected face -> activates human contradiction guard against "no humans"
    db.insert(mediaFaces)
      .values({
        id: randomUUID(),
        mediaId: catTarget,
        personId: null,
        confidence: 0.92,
        detectionSource: DetectionSource.ML,
      })
      .run();

    const knnRes = await apiJson<MediaTagSuggestionsResponse>(
      `/tags/media/${catTarget}/suggestions`
    );
    assert.equal(knnRes.status, 200);
    assert.ok(knnRes.body.data!.neighborCount >= 4);

    const suggestedTagNames = knnRes.body.data!.items.map((item) => item.tag.name);
    assert.ok(
      suggestedTagNames.includes("fluffy"),
      `Expected #fluffy in k-NN suggestions, got: ${JSON.stringify(suggestedTagNames)}`
    );
    assert.ok(
      !suggestedTagNames.includes("rating:safe"),
      "rating:* tags must never be suggested via visual k-NN"
    );
    assert.ok(
      !suggestedTagNames.includes("no humans"),
      "'no humans' must be blocked when target media has a human face signal"
    );
    assert.ok(
      !suggestedTagNames.includes("rare-auto-tag"),
      "Low-consensus single-neighbor auto tag must be filtered out"
    );
  });
}
