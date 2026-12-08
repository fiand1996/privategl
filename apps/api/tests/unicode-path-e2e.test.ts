import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";

const tempRoot = mkdtempSync(join(tmpdir(), "privategl-unicode-e2e-"));
const dbPath = join(tempRoot, "data", "app.db");
const libRoot = join(tempRoot, "library");

// Configure isolated test environment BEFORE importing API config/db singletons
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = dbPath;
process.env.REDIS_URL = "redis://127.0.0.1:6399";
process.env.ENABLE_SWAGGER = "false";
process.env.JWT_SECRET = "test_secret_unicode_path_e2e_1234567890";

// Explicit NFD vs NFC constants so formatters never rewrite Unicode combining marks
const NFD_PARTY = "誕生日\u30CF\u309Aーティ"; // ハ + \u309A (macOS NFD style)
const NFC_PARTY = "誕生日\u30D1ーティ"; // パ (precomposed NFC)
const NFD_PHOTO_NAME = "記念写真_\u30CF\u309Aーティ.png";
const EMOJI_SUBDIR = "2026 🎉";
const PERCENT_SUBDIR = "100% fun";
const LITERAL_PCT20_DIR = "promo%20april";
const SPECIAL_CHARS_DIR = "A & B (2026) 'Test'";
const UPLOAD_SUBDIR = "二次会 🍰";
const UPLOAD_FILENAME = "乾杯_\u30CF\u309A.png";

async function createSamplePng(destPath: string, rgb: { r: number; g: number; b: number }): Promise<Buffer> {
  mkdirSync(resolve(destPath, ".."), { recursive: true });
  const buf = await sharp({
    create: {
      width: 32,
      height: 24,
      channels: 3,
      background: rgb,
    },
  })
    .png()
    .toBuffer();
  await sharp(buf).toFile(destPath);
  return buf;
}

describeSuite();

function describeSuite(): void {
  let serverUrl = "";
  let stopServer: (() => Promise<void>) | null = null;
  let token = "";
  let spaceId = "";
  let libraryId = "";
  let partyDirOnDisk = "";

  // Lazy-loaded modules initialized after env setup
  let sqlite: typeof import("../src/common/db/index.js").sqlite;
  let db: typeof import("../src/common/db/index.js").db;
  let eq: typeof import("drizzle-orm").eq;
  let mediaItems: typeof import("../src/features/photos/schema/photo.schema.js").mediaItems;
  let ScannerService: typeof import("../src/features/libraries/service/scanner.service.js").ScannerService;
  let generateDeterministicId: typeof import("../src/features/libraries/service/scanner.service.js").generateDeterministicId;
  let getRedisConnection: typeof import("../src/common/queue/index.js").getRedisConnection;
  let closeQueues: (() => Promise<void>) | null = null;

  async function apiJson<T>(
    path: string,
    init: RequestInit = {}
  ): Promise<{ status: number; body: { success?: boolean; data?: T; message?: string; error?: string } }> {
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (spaceId) headers.set("X-Space-Id", spaceId);
    if (init.body && typeof init.body === "string" && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const res = await fetch(`${serverUrl}${path}`, { ...init, headers });
    const text = await res.text();
    const parsed = text ? (JSON.parse(text) as { success?: boolean; data?: T; message?: string; error?: string }) : {};
    return { status: res.status, body: parsed };
  }

  before(async () => {
    const dbMod = await import("../src/common/db/index.js");
    sqlite = dbMod.sqlite;
    db = dbMod.db;
    dbMod.runMigrations();

    const { SearchIndexService } = await import("../src/features/photos/service/search-index.service.js");
    SearchIndexService.ensureFtsSchema();

    const queueMod = await import("../src/common/queue/index.js");
    getRedisConnection = queueMod.getRedisConnection;
    // Bypass Redis so standalone test runs inline sharp thumbnails cleanly without a Redis daemon
    queueMod.thumbnailQueue.addBulk = (async () => {
      throw new Error("Redis disabled in standalone E2E test");
    }) as typeof queueMod.thumbnailQueue.addBulk;
    queueMod.thumbnailQueue.add = (async () => {
      throw new Error("Redis disabled in standalone E2E test");
    }) as typeof queueMod.thumbnailQueue.add;
    closeQueues = async () => {
      await Promise.allSettled([queueMod.thumbnailQueue.close(), queueMod.mlQueue.close()]);
    };
    queueMod.getRedisConnection().on("error", () => {});

    ({ eq } = await import("drizzle-orm"));
    ({ mediaItems } = await import("../src/features/photos/schema/photo.schema.js"));
    ({ ScannerService, generateDeterministicId } = await import(
      "../src/features/libraries/service/scanner.service.js"
    ));

    // Seed real Unicode / NFD / special-character media directories on disk
    partyDirOnDisk = join(libRoot, NFD_PARTY);
    await createSamplePng(join(partyDirOnDisk, NFD_PHOTO_NAME), { r: 220, g: 80, b: 90 });
    await createSamplePng(
      join(partyDirOnDisk, EMOJI_SUBDIR, PERCENT_SUBDIR, "cake.png"),
      { r: 80, g: 170, b: 220 }
    );
    await createSamplePng(join(libRoot, LITERAL_PCT20_DIR, "sample.png"), { r: 90, g: 190, b: 110 });
    await createSamplePng(join(libRoot, SPECIAL_CHARS_DIR, "photo.png"), { r: 200, g: 180, b: 70 });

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

    // Register initial user, inspect default Space, create Library
    const reg = await apiJson<{
      token: string;
      user: { id: string };
    }>("/auth/register", {
      method: "POST",
      body: JSON.stringify({
        username: "unicode_tester",
        email: "unicode@example.com",
        password: "secret_password_123",
      }),
    });
    assert.equal(reg.status, 201, `register failed: ${JSON.stringify(reg.body)}`);
    token = reg.body.data!.token;

    const spacesRes = await apiJson<{ id: string }[]>("/spaces");
    assert.equal(spacesRes.status, 200);
    spaceId = spacesRes.body.data![0]!.id;

    const libRes = await apiJson<{ id: string; path: string }>("/libraries", {
      method: "POST",
      body: JSON.stringify({
        name: "Unicode Library",
        path: libRoot,
        autoScan: false,
      }),
    });
    assert.equal(libRes.status, 201, `create library failed: ${JSON.stringify(libRes.body)}`);
    libraryId = libRes.body.data!.id;
  });

  after(async () => {
    if (stopServer) await stopServer();
    if (closeQueues) {
      await Promise.race([
        closeQueues(),
        new Promise<void>((r) => setTimeout(r, 200).unref()),
      ]);
    }
    if (getRedisConnection) {
      getRedisConnection().disconnect(false);
    }
    if (sqlite) {
      sqlite.close();
    }
    rmSync(tempRoot, { recursive: true, force: true });
  });

  test("End-to-end Unicode NFD/NFC, %20, emoji, search, stream, mkdir, upload, move, delete, and legacy NFC upgrade", async () => {
    // 1. Scan full library (Hulu: Disk -> ScannerService -> SQLite + FTS5 + Directory Albums + Thumbnails)
    const scanProgress = await ScannerService.scanLibrary(libraryId, "full" as never);
    assert.equal(scanProgress.errorsCount, 0, "scan should have 0 errors");
    assert.equal(scanProgress.newItemsIndexed, 4, "all 4 Unicode/special photos must be indexed");

    // 2. Verify DB stores raw disk path form (never force-mutated)
    const allRows = db
      .select()
      .from(mediaItems)
      .where(eq(mediaItems.libraryId, libraryId))
      .all();
    assert.equal(allRows.length, 4);

    const nfdRow = allRows.find((r) => r.filename.includes("記念写真"));
    assert.ok(nfdRow, "NFD photo row must exist");
    assert.equal(nfdRow.directoryPath, partyDirOnDisk);
    assert.equal(nfdRow.absolutePath, join(partyDirOnDisk, NFD_PHOTO_NAME));
    assert.ok(existsSync(nfdRow.absolutePath), "DB absolutePath must resolve on disk");

    // 3. Browse root folders via real HTTP
    const browseRoot = await apiJson<{
      folders: { name: string; path: string; itemCount: number; coverMediaId: string | null }[];
    }>(`/folders/browse?libraryId=${encodeURIComponent(libraryId)}`);
    assert.equal(browseRoot.status, 200);
    const rootFolders = browseRoot.body.data!.folders;

    const partyFolder = rootFolders.find((f) => f.name.normalize("NFC") === NFC_PARTY);
    assert.ok(partyFolder, "party folder must be listed");
    assert.equal(partyFolder.itemCount, 1, "NFD party folder must show exact itemCount=1 (not 0)");
    assert.ok(partyFolder.coverMediaId, "NFD party folder must have coverMediaId");

    const pct20Folder = rootFolders.find((f) => f.name === LITERAL_PCT20_DIR);
    assert.ok(pct20Folder && pct20Folder.itemCount === 1, "promo%20april folder must match");

    const specialFolder = rootFolders.find((f) => f.name === SPECIAL_CHARS_DIR);
    assert.ok(specialFolder && specialFolder.itemCount === 1, "special char folder must match");

    // 4. Browse via HTTP with URL-encoded raw NFD AND cross-form NFC query
    const browseNfd = await apiJson<{
      folders: { name: string; path: string }[];
      media: { id: string; filename: string }[];
    }>(`/folders/browse?libraryId=${encodeURIComponent(libraryId)}&path=${encodeURIComponent(partyFolder.path)}`);
    assert.equal(browseNfd.status, 200);
    assert.equal(browseNfd.body.data!.media.length, 1);
    assert.equal(browseNfd.body.data!.media[0]!.filename, NFD_PHOTO_NAME);
    assert.equal(browseNfd.body.data!.folders[0]!.name, EMOJI_SUBDIR);

    const browseCrossNfc = await apiJson<{
      media: { id: string }[];
    }>(`/folders/browse?libraryId=${encodeURIComponent(libraryId)}&path=${encodeURIComponent(NFC_PARTY)}`);
    assert.equal(browseCrossNfc.status, 200);
    assert.equal(browseCrossNfc.body.data!.media.length, 1);

    // 5. Browse nested emoji + 100% folder and literal promo%20april folder
    const nestedPath = `${partyFolder.path}/${EMOJI_SUBDIR}/${PERCENT_SUBDIR}`;
    const browseNested = await apiJson<{
      media: { filename: string }[];
      breadcrumbs: { name: string; path: string }[];
    }>(`/folders/browse?libraryId=${encodeURIComponent(libraryId)}&path=${encodeURIComponent(nestedPath)}`);
    assert.equal(browseNested.status, 200);
    assert.equal(browseNested.body.data!.media[0]!.filename, "cake.png");
    assert.equal(browseNested.body.data!.breadcrumbs.length, 4);

    const browsePct20 = await apiJson<{
      media: { id: string; filename: string }[];
    }>(`/folders/browse?libraryId=${encodeURIComponent(libraryId)}&path=${encodeURIComponent(LITERAL_PCT20_DIR)}`);
    assert.equal(browsePct20.status, 200);
    assert.equal(browsePct20.body.data!.media[0]!.filename, "sample.png");
    const samplePhotoId = browsePct20.body.data!.media[0]!.id;

    // 6. PhotoService timeline folderPath filter (both NFD & NFC) + FTS5 search
    const timelineNfd = await apiJson<{ groups: { items: { id: string }[] }[]; totalItems: number }>(
      `/photos/timeline?folderPath=${encodeURIComponent(partyDirOnDisk)}`
    );
    assert.equal(timelineNfd.status, 200);
    assert.equal(
      timelineNfd.body.data!.groups.flatMap((g) => g.items).length,
      1
    );

    const timelineNfc = await apiJson<{ groups: { items: { id: string }[] }[]; totalItems: number }>(
      `/photos/timeline?folderPath=${encodeURIComponent(partyDirOnDisk.normalize("NFC"))}`
    );
    assert.equal(timelineNfc.status, 200);
    assert.equal(
      timelineNfc.body.data!.groups.flatMap((g) => g.items).length,
      1
    );

    const searchNfc = await apiJson<{ groups: { items: { id: string }[] }[]; totalItems: number }>(
      `/photos/timeline?q=${encodeURIComponent("パーティ")}`
    );
    assert.equal(searchNfc.status, 200);
    assert.ok(
      searchNfc.body.data!.groups.flatMap((g) => g.items).length >= 1,
      "FTS5 must find NFD party items with NFC query"
    );

    // 7. Directory Albums check
    const dirAlbums = await apiJson<{ items: { name: string; itemCount: number }[] }>(
      "/albums?type=directory&limit=50"
    );
    assert.equal(dirAlbums.status, 200);
    assert.equal(dirAlbums.body.data!.items.length, 4);

    // 8. Stream original image + thumbnail over HTTP (Hilir: StreamController)
    const fileRes = await fetch(`${serverUrl}/photos/${nfdRow.id}/file?download=1`, {
      headers: { Authorization: `Bearer ${token}`, "X-Space-Id": spaceId },
    });
    assert.equal(fileRes.status, 200);
    assert.equal(fileRes.headers.get("content-type"), "image/png");
    const cd = fileRes.headers.get("content-disposition") ?? "";
    assert.ok(cd.includes("filename*=UTF-8''"), "must emit RFC 5987 UTF-8 filename");
    assert.ok((await fileRes.arrayBuffer()).byteLength > 0);

    const thumbRes = await fetch(`${serverUrl}/photos/${nfdRow.id}/thumbnail?size=small`, {
      headers: { Authorization: `Bearer ${token}`, "X-Space-Id": spaceId },
    });
    assert.equal(thumbRes.status, 200);
    assert.ok((await thumbRes.arrayBuffer()).byteLength > 0);

    // 9. Create folder + UTF-8 >255 byte guard
    const mkRes = await apiJson<{ name: string; path: string }>("/folders/mkdir", {
      method: "POST",
      body: JSON.stringify({
        libraryId,
        parentPath: partyFolder.path,
        name: UPLOAD_SUBDIR,
      }),
    });
    assert.equal(mkRes.status, 201, `mkdir failed: ${JSON.stringify(mkRes.body)}`);
    const createdSubPath = mkRes.body.data!.path;

    const tooLongRes = await apiJson("/folders/mkdir", {
      method: "POST",
      body: JSON.stringify({
        libraryId,
        parentPath: partyFolder.path,
        name: "あ".repeat(90), // 270 UTF-8 bytes > 255
      }),
    });
    assert.equal(tooLongRes.status, 400);

    // 10. Upload media via HTTP stream into Unicode subfolder
    const uploadBuf = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 250, g: 220, b: 100 } },
    })
      .png()
      .toBuffer();

    const uploadRes = await fetch(
      `${serverUrl}/folders/upload?libraryId=${encodeURIComponent(libraryId)}&path=${encodeURIComponent(createdSubPath)}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "X-Space-Id": spaceId,
          "X-File-Name": encodeURIComponent(UPLOAD_FILENAME),
          "Content-Type": "application/octet-stream",
        },
        body: new Uint8Array(uploadBuf),
      }
    );
    assert.equal(uploadRes.status, 201);
    const uploadJson = (await uploadRes.json()) as { data: { finalFilename: string; item: { id: string } } };
    assert.equal(uploadJson.data.finalFilename, UPLOAD_FILENAME);

    // 11. Move media out of promo%20april into Unicode subfolder, then delete empty promo%20april
    const moveRes = await apiJson<{ movedMediaCount: number; failedCount: number }>(
      "/folders/entries/move",
      {
        method: "POST",
        body: JSON.stringify({
          sourceLibraryId: libraryId,
          mediaIds: [samplePhotoId],
          targetLibraryId: libraryId,
          targetPath: createdSubPath,
        }),
      }
    );
    assert.equal(moveRes.status, 200);
    assert.equal(moveRes.body.data!.movedMediaCount, 1);
    assert.equal(moveRes.body.data!.failedCount, 0);

    const delRes = await apiJson<{ deletedFoldersCount: number }>("/folders/entries/delete", {
      method: "POST",
      body: JSON.stringify({
        libraryId,
        folderPaths: [LITERAL_PCT20_DIR],
      }),
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.data!.deletedFoldersCount, 1);
    assert.equal(existsSync(join(libRoot, LITERAL_PCT20_DIR)), false);

    // 12. Legacy NFC DB migration safety check: seed a file on disk + insert its legacy NFC DB record,
    // then run incremental scan and verify the existing ID & user metadata survive while paths migrate to raw disk form.
    const legacyNfdFilename = "legacy_\u30CF\u309A.png";
    const legacyFileOnDisk = join(partyDirOnDisk, legacyNfdFilename);
    await createSamplePng(legacyFileOnDisk, { r: 120, g: 90, b: 220 });
    const { statSync } = await import("node:fs");
    const legacyStat = statSync(legacyFileOnDisk);
    const legacyNfcRel = `${NFC_PARTY}/${legacyNfdFilename.normalize("NFC")}`;
    const legacyId = generateDeterministicId(libraryId, legacyNfcRel);
    const legacyAbs = join(libRoot, legacyNfcRel);
    const legacyDir = join(libRoot, NFC_PARTY);

    db.insert(mediaItems)
      .values({
        id: legacyId,
        spaceId,
        libraryId,
        directoryPath: legacyDir,
        filename: legacyNfdFilename.normalize("NFC"),
        relativePath: legacyNfcRel,
        absolutePath: legacyAbs,
        mediaType: "photo" as never,
        mimeType: "image/png",
        sizeBytes: legacyStat.size,
        fileCreatedAt: legacyStat.birthtime,
        fileModifiedAt: legacyStat.mtime,
        hash: "legacy-preseeded-hash",
        isFavorite: true,
        rating: 5,
      })
      .run();

    const rescanProgress = await ScannerService.scanLibrary(libraryId, "incremental" as never);
    assert.equal(rescanProgress.errorsCount, 0);

    const migratedRow = db.select().from(mediaItems).where(eq(mediaItems.id, legacyId)).get();
    assert.ok(migratedRow, "legacy mediaId must NOT be pruned or replaced by duplicate");
    assert.equal(migratedRow.isFavorite, true, "existing user metadata (isFavorite) must survive");
    assert.equal(migratedRow.rating, 5, "existing user metadata (rating) must survive");
    assert.equal(migratedRow.directoryPath, partyDirOnDisk, "DB directoryPath must migrate to raw disk path");
    assert.equal(migratedRow.absolutePath, legacyFileOnDisk);
  });
}
