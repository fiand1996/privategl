import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";
import { DetectionSource, type PersonRecord } from "@repo/contracts";

const tempRoot = mkdtempSync(join(tmpdir(), "privategl-face-learning-"));
const dbPath = join(tempRoot, "data", "app.db");
const libRoot = join(tempRoot, "lib");

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = dbPath;
process.env.REDIS_URL = "redis://127.0.0.1:6399";
process.env.ENABLE_SWAGGER = "false";
process.env.JWT_SECRET = "test_secret_face_learning_1234567890";

const FACE_DIMS = 512;

function unitVec(weights: Record<number, number>): Float32Array {
  const vec = new Float32Array(FACE_DIMS);
  let normSq = 0;
  for (const [axisStr, val] of Object.entries(weights)) {
    const axis = Number(axisStr);
    vec[axis] = val;
    normSq += val * val;
  }
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (let i = 0; i < FACE_DIMS; i++) vec[i] = vec[i]! / norm;
  }
  return vec;
}

function vecToBuf(vec: Float32Array): Buffer {
  return Buffer.from(vec.buffer, vec.byteOffset, vec.byteLength);
}

describeFaceLearningSuite();

function describeFaceLearningSuite(): void {
  let serverUrl = "";
  let stopServer: (() => Promise<void>) | null = null;
  let closeQueues: (() => Promise<void>) | null = null;

  let token = "";
  let spaceId = "";
  let mediaIds: string[] = [];

  let sqlite: typeof import("../src/common/db/index.js").sqlite;
  let db: typeof import("../src/common/db/index.js").db;
  let eq: typeof import("drizzle-orm").eq;
  let mediaFaces: typeof import("../src/features/people/schema/people.schema.js").mediaFaces;
  let personFaceRejections: typeof import("../src/features/people/schema/people.schema.js").personFaceRejections;
  let FaceClusteringService: typeof import("../src/features/ml/service/face-clustering.service.js").FaceClusteringService;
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

  function insertMlFace(opts: {
    mediaId: string;
    personId: string | null;
    vec: Float32Array;
    confidence?: number;
  }): string {
    const id = randomUUID();
    db.insert(mediaFaces)
      .values({
        id,
        mediaId: opts.mediaId,
        personId: opts.personId,
        embedding: vecToBuf(opts.vec),
        confidence: opts.confidence ?? 0.95,
        detectionSource: DetectionSource.ML,
        modelName: "buffalo_l",
      })
      .run();
    return id;
  }

  function getFacePersonId(faceId: string): string | null {
    return (
      db
        .select({ personId: mediaFaces.personId })
        .from(mediaFaces)
        .where(eq(mediaFaces.id, faceId))
        .get()?.personId ?? null
    );
  }

  before(async () => {
    mkdirSync(join(tempRoot, "data"), { recursive: true });
    mkdirSync(libRoot, { recursive: true });

    // Create 14 distinct tiny images for face hosts
    for (let i = 0; i < 14; i++) {
      await sharp({
        create: { width: 24, height: 24, channels: 3, background: { r: 20 + i * 15, g: 80, b: 140 } },
      })
        .png()
        .toFile(join(libRoot, `face_host_${String(i).padStart(2, "0")}.png`));
    }

    const dbMod = await import("../src/common/db/index.js");
    sqlite = dbMod.sqlite;
    db = dbMod.db;
    dbMod.runMigrations();

    const { SearchIndexService } = await import(
      "../src/features/photos/service/search-index.service.js"
    );
    SearchIndexService.ensureFtsSchema();

    eq = (await import("drizzle-orm")).eq;
    const peopleSchema = await import("../src/features/people/schema/people.schema.js");
    mediaFaces = peopleSchema.mediaFaces;
    personFaceRejections = peopleSchema.personFaceRejections;

    FaceClusteringService = (
      await import("../src/features/ml/service/face-clustering.service.js")
    ).FaceClusteringService;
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
        username: "face_owner",
        email: "face@example.com",
        password: "face_password_123",
      }),
    });
    assert.equal(reg.status, 201);
    token = reg.body.data!.token;

    const spaces = await apiJson<Array<{ id: string }>>("/spaces");
    spaceId = spaces.body.data![0]!.id;

    const libRes = await apiJson<{ id: string }>("/libraries", {
      method: "POST",
      body: JSON.stringify({ name: "Faces Lib", path: libRoot }),
    });
    assert.equal(libRes.status, 201);
    await ScannerService.scanLibrary(libRes.body.data!.id);

    const timeline = await apiJson<{ groups: Array<{ items: Array<{ id: string }> }> }>(
      "/photos/timeline?limit=50"
    );
    assert.equal(timeline.status, 200);
    mediaIds = timeline.body.data!.groups.flatMap((g) => g.items).map((m) => m.id);
    assert.equal(mediaIds.length, 14);
  });

  after(async () => {
    await ExploreRollupService?.shutdown();
    if (stopServer) await stopServer();
    if (closeQueues) await closeQueues();
    getRedisConnection?.().disconnect();
    sqlite?.close();
    rmSync(tempRoot, { recursive: true, force: true });
  });

  test("Multi-prototype matching, negative memory (unassign suppression), ambiguity guard, and post-merge sweep", async () => {
    // Create Alice (Person A) and Bob (Person B)
    const aliceRes = await apiJson<PersonRecord>("/people", {
      method: "POST",
      body: JSON.stringify({ name: "Alice" }),
    });
    assert.equal(aliceRes.status, 201);
    const aliceId = aliceRes.body.data!.id;

    const bobRes = await apiJson<PersonRecord>("/people", {
      method: "POST",
      body: JSON.stringify({ name: "Bob" }),
    });
    assert.equal(bobRes.status, 201);
    const bobId = bobRes.body.data!.id;

    // 1. Multi-prototype setup for Alice:
    //    Sub-cluster 1 (frontal, near axis 0): 2 faces
    //    Sub-cluster 2 (side profile / sunglasses, near axis 1, orthogonal to axis 0): 2 faces
    insertMlFace({ mediaId: mediaIds[0]!, personId: aliceId, vec: unitVec({ 0: 1.0, 10: 0.05 }) });
    insertMlFace({ mediaId: mediaIds[1]!, personId: aliceId, vec: unitVec({ 0: 1.0, 10: -0.05 }) });
    insertMlFace({ mediaId: mediaIds[2]!, personId: aliceId, vec: unitVec({ 1: 1.0, 11: 0.05 }) });
    insertMlFace({ mediaId: mediaIds[3]!, personId: aliceId, vec: unitVec({ 1: 1.0, 11: -0.05 }) });
    await FaceClusteringService.recomputePersonCentroid(spaceId, aliceId);

    // Bob lives near axis 2
    insertMlFace({ mediaId: mediaIds[4]!, personId: bobId, vec: unitVec({ 2: 1.0, 12: 0.03 }) });
    insertMlFace({ mediaId: mediaIds[5]!, personId: bobId, vec: unitVec({ 2: 1.0, 12: -0.03 }) });
    await FaceClusteringService.recomputePersonCentroid(spaceId, bobId);

    // 2. Negative memory via HTTP unassign:
    //    A lookalike face (cos ~0.76 with Alice axis 0, tilted toward axis 3) was wrongly assigned to Alice
    const lookalikeVec = unitVec({ 0: 0.76, 3: 0.65 });
    const rejectedFaceId = insertMlFace({
      mediaId: mediaIds[6]!,
      personId: aliceId,
      vec: lookalikeVec,
    });

    const unassignRes = await apiJson<{
      unassigned: boolean;
      deleted: boolean;
      previousPersonId: string | null;
    }>(`/people/faces/${rejectedFaceId}/unassign`, { method: "POST" });
    assert.equal(unassignRes.status, 200);
    assert.equal(unassignRes.body.data?.unassigned, true);
    assert.equal(unassignRes.body.data?.deleted, false, "ML face stays unassigned rather than deleted");
    assert.equal(unassignRes.body.data?.previousPersonId, aliceId);
    assert.equal(getFacePersonId(rejectedFaceId), null);

    // Verify negative rejection row was persisted for Alice
    const rejectionRows = db
      .select()
      .from(personFaceRejections)
      .where(eq(personFaceRejections.personId, aliceId))
      .all();
    assert.equal(rejectionRows.length, 1);

    // 3. Seed unassigned test faces before running clustering:
    //    a) Similar twin to the rejected lookalike (cos > 0.99 with lookalikeVec, cos ~0.76 with Alice) -> MUST BE SUPPRESSED
    const similarRejectedTwinId = insertMlFace({
      mediaId: mediaIds[7]!,
      personId: null,
      vec: unitVec({ 0: 0.75, 3: 0.66 }),
    });
    //    b) True side-profile match to Alice's 2nd prototype (axis 1) -> MUST MATCH Alice via multi-prototype
    const sideProfileMatchId = insertMlFace({
      mediaId: mediaIds[8]!,
      personId: null,
      vec: unitVec({ 1: 0.98, 11: 0.12 }),
    });
    //    c) Ambiguous face equidistant between Alice (axis 0) and Bob (axis 2): cos=0.707 to both -> MUST STAY UNASSIGNED
    const ambiguousFaceId = insertMlFace({
      mediaId: mediaIds[9]!,
      personId: null,
      vec: unitVec({ 0: 1.0, 2: 1.0 }),
    });

    FaceClusteringService.assignAndClusterSpaceFaces(spaceId);

    // Note: rejectedFaceId and similarRejectedTwinId are very close to each other (>= 0.60), so
    // clustering may form a brand-new separate cluster for them — what matters is they must NEVER
    // be re-assigned to Alice!
    assert.notEqual(
      getFacePersonId(rejectedFaceId),
      aliceId,
      "Unassigned exact face must not be re-assigned to Alice"
    );
    assert.notEqual(
      getFacePersonId(similarRejectedTwinId),
      aliceId,
      "Face closely matching a rejected embedding must not be assigned to Alice"
    );
    assert.equal(
      getFacePersonId(sideProfileMatchId),
      aliceId,
      "Side-profile face must match Alice via her secondary prototype"
    );
    assert.equal(
      getFacePersonId(ambiguousFaceId),
      null,
      "Equidistant ambiguous face must remain unassigned due to ambiguity margin guard"
    );

    // 4. Post-merge sweep:
    //    Create Person C (near axis 5) with 2 faces + 1 unassigned face near axis 5, then merge C into Alice
    const personCRes = await apiJson<PersonRecord>("/people", {
      method: "POST",
      body: JSON.stringify({ name: "Alice (Old Photos)" }),
    });
    assert.equal(personCRes.status, 201);
    const personCId = personCRes.body.data!.id;

    insertMlFace({ mediaId: mediaIds[10]!, personId: personCId, vec: unitVec({ 5: 1.0, 15: 0.04 }) });
    insertMlFace({ mediaId: mediaIds[11]!, personId: personCId, vec: unitVec({ 5: 1.0, 15: -0.04 }) });
    await FaceClusteringService.recomputePersonCentroid(spaceId, personCId);

    const pendingSweepFaceId = insertMlFace({
      mediaId: mediaIds[12]!,
      personId: null,
      vec: unitVec({ 5: 0.99, 15: 0.08 }),
    });

    const mergeRes = await apiJson<PersonRecord>("/people/merge", {
      method: "POST",
      body: JSON.stringify({
        sourcePersonId: personCId,
        targetPersonId: aliceId,
      }),
    });
    assert.equal(mergeRes.status, 200);
    assert.equal(
      getFacePersonId(pendingSweepFaceId),
      aliceId,
      "Post-merge sweep must automatically assign matching unassigned faces to merged target"
    );
  });
}
