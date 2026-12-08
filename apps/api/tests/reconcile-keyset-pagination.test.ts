import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { MediaType, ScanStatus } from "@repo/contracts";

const tempRoot = mkdtempSync(join(tmpdir(), "privategl-reconcile-keyset-"));
const dbPath = join(tempRoot, "data", "app.db");
const libRoot = join(tempRoot, "library");

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = dbPath;
process.env.REDIS_URL = "redis://127.0.0.1:6399";
process.env.ENABLE_SWAGGER = "false";
process.env.JWT_SECRET = "test_secret_reconcile_keyset_1234567890";

describeReconcileSuite();

function describeReconcileSuite(): void {
  let runMigrations: typeof import("../src/common/db/index.js").runMigrations;
  let db: typeof import("../src/common/db/index.js").db;
  let sqlite: typeof import("../src/common/db/index.js").sqlite;
  let users: typeof import("../src/features/auth/schema/auth.schema.js").users;
  let spaces: typeof import("../src/features/spaces/schema/space.schema.js").spaces;
  let libraries: typeof import("../src/features/libraries/schema/library.schema.js").libraries;
  let mediaItems: typeof import("../src/features/photos/schema/photo.schema.js").mediaItems;
  let reconcileDeletedMedia: typeof import("../src/features/libraries/helper/scanner-reconcile.helper.js").reconcileDeletedMedia;
  let eq: typeof import("drizzle-orm").eq;
  let getRedisConnection: typeof import("../src/common/queue/index.js").getRedisConnection;

  const userId = "u_reconcile_test";
  const spaceId = "sp_reconcile_test";
  const libraryId = "lib_reconcile_test";
  const TOTAL_ROWS = 2250;
  const MISSING_INDEXES = new Set([5, 1005, 2210]);

  before(async () => {
    mkdirSync(join(tempRoot, "data"), { recursive: true });
    mkdirSync(libRoot, { recursive: true });

    ({ runMigrations, db, sqlite } = await import("../src/common/db/index.js"));
    ({ users } = await import("../src/features/auth/schema/auth.schema.js"));
    ({ spaces } = await import("../src/features/spaces/schema/space.schema.js"));
    ({ libraries } = await import("../src/features/libraries/schema/library.schema.js"));
    ({ mediaItems } = await import("../src/features/photos/schema/photo.schema.js"));
    ({ reconcileDeletedMedia } = await import("../src/features/libraries/helper/scanner-reconcile.helper.js"));
    ({ eq } = await import("drizzle-orm"));
    ({ getRedisConnection } = await import("../src/common/queue/index.js"));

    runMigrations();

    db.insert(users)
      .values({
        id: userId,
        username: "reconcile_tester",
        passwordHash: "hash",
      })
      .run();

    db.insert(spaces)
      .values({
        id: spaceId,
        name: "Keyset Test Space",
        isDefault: true,
        createdBy: userId,
      })
      .run();

    db.insert(libraries)
      .values({
        id: libraryId,
        spaceId,
        name: "Large Library",
        path: libRoot,
        isEnabled: true,
        scanStatus: ScanStatus.IDLE,
        itemCount: TOTAL_ROWS,
      })
      .run();

    const now = new Date();
    const liveFilePath = join(libRoot, "img-1500.jpg");
    writeFileSync(liveFilePath, Buffer.from("fake-jpg"));

    db.transaction((tx) => {
      for (let i = 0; i < TOTAL_ROWS; i++) {
        const padded = String(i).padStart(4, "0");
        const isMissing = MISSING_INDEXES.has(i);
        const absPath = isMissing
          ? join(libRoot, `missing-${padded}.jpg`)
          : join(libRoot, `img-${padded}.jpg`);
        tx.insert(mediaItems)
          .values({
            id: `m_${padded}`,
            spaceId,
            libraryId,
            filename: `img-${padded}.jpg`,
            relativePath: `img-${padded}.jpg`,
            directoryPath: libRoot,
            absolutePath: absPath,
            mediaType: MediaType.PHOTO,
            mimeType: "image/jpeg",
            sizeBytes: 1024,
            fileCreatedAt: now,
            fileModifiedAt: now,
            hasThumbnail: false,
          })
          .run();
      }
    });
  });

  after(async () => {
    try {
      const redis = getRedisConnection();
      redis.disconnect();
    } catch {
      // ignore
    }
    try {
      sqlite.close();
    } catch {
      // ignore
    }
    rmSync(tempRoot, { recursive: true, force: true });
  });

  test("preserves unmounted drive safety guard and reconciles deletions across multiple keyset pages", async () => {
    // 1) Empty seenMediaIds on a >=50 item library must skip reconciliation completely
    const guardedPruned = await reconcileDeletedMedia(libraryId, spaceId, libRoot, {
      lastBroadcastAt: Date.now(),
      lastDbCountSync: 0,
      seenMediaIds: new Set<string>(),
      failedDirectories: [],
      pendingFtsIds: [],
      scanConcurrency: 3,
      scanYieldMs: 15,
    });
    assert.equal(guardedPruned, 0);

    // 2) Populate seenMediaIds for all items except MISSING_INDEXES + one live-disk item (m_1500)
    const seen = new Set<string>();
    for (let i = 0; i < TOTAL_ROWS; i++) {
      if (MISSING_INDEXES.has(i) || i === 1500) continue;
      seen.add(`m_${String(i).padStart(4, "0")}`);
    }

    const pruned = await reconcileDeletedMedia(libraryId, spaceId, libRoot, {
      lastBroadcastAt: Date.now(),
      lastDbCountSync: 0,
      seenMediaIds: seen,
      failedDirectories: [],
      pendingFtsIds: [],
      scanConcurrency: 3,
      scanYieldMs: 15,
    });

    // Only the 3 genuinely missing disk paths (pages 1, 2, 3) are pruned; m_1500 stays because its file exists
    assert.equal(pruned, MISSING_INDEXES.size);

    const remaining = db
      .select({ id: mediaItems.id })
      .from(mediaItems)
      .where(eq(mediaItems.libraryId, libraryId))
      .all();
    assert.equal(remaining.length, TOTAL_ROWS - MISSING_INDEXES.size);
    const remainingSet = new Set(remaining.map((r) => r.id));
    assert.equal(remainingSet.has("m_1500"), true);
    for (const idx of MISSING_INDEXES) {
      assert.equal(remainingSet.has(`m_${String(idx).padStart(4, "0")}`), false);
    }
  });
}
