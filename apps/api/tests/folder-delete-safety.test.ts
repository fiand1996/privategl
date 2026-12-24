import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";
import { type DeleteEntriesResult, type FolderBrowseResponse } from "@repo/contracts";

const tempRoot = mkdtempSync(join(tmpdir(), "privategl-folder-del-safety-"));
const dbPath = join(tempRoot, "data", "app.db");
const libMainRoot = join(tempRoot, "lib-main");
const libBulkRoot = join(tempRoot, "lib-bulk");
const libCaseRoot = join(tempRoot, "lib-case");

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = dbPath;
process.env.REDIS_URL = "redis://127.0.0.1:6399";
process.env.ENABLE_SWAGGER = "false";
process.env.JWT_SECRET = "test_secret_folder_del_safety_1234567890";

describeFolderDeleteSafetySuite();

function describeFolderDeleteSafetySuite(): void {
  let serverUrl = "";
  let stopServer: (() => Promise<void>) | null = null;
  let closeQueues: (() => Promise<void>) | null = null;

  let token = "";
  let spaceOneId = "";
  let spaceTwoId = "";
  let tinyPngBuffer: Buffer;

  let sqlite: typeof import("../src/common/db/index.js").sqlite;
  let ScannerService: typeof import("../src/features/libraries/service/scanner.service.js").ScannerService;
  let ExploreRollupService: typeof import("../src/features/explore/service/explore-rollup.service.js").ExploreRollupService;
  let isCaseInsensitiveFs: typeof import("../src/features/folders/helper/folder.helper.js").isCaseInsensitiveFs;
  let getRedisConnection: typeof import("../src/common/queue/index.js").getRedisConnection;

  async function apiJson<T>(
    path: string,
    activeSpaceId?: string,
    init: RequestInit = {}
  ): Promise<{
    status: number;
    body: {
      success?: boolean;
      data?: T;
      error?: { code?: string; message?: string; details?: Record<string, unknown> };
    };
  }> {
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (activeSpaceId) headers.set("X-Space-Id", activeSpaceId);
    if (init.body && typeof init.body === "string" && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const res = await fetch(`${serverUrl}${path}`, { ...init, headers });
    const text = await res.text();
    return {
      status: res.status,
      body: text ? (JSON.parse(text) as ReturnType<typeof JSON.parse>) : {},
    };
  }

  function writeTinyPng(destPath: string): void {
    mkdirSync(resolve(destPath, ".."), { recursive: true });
    writeFileSync(destPath, tinyPngBuffer);
  }

  before(async () => {
    mkdirSync(join(tempRoot, "data"), { recursive: true });
    mkdirSync(libMainRoot, { recursive: true });
    mkdirSync(libBulkRoot, { recursive: true });
    mkdirSync(libCaseRoot, { recursive: true });

    tinyPngBuffer = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 90, g: 150, b: 220 } },
    })
      .png()
      .toBuffer();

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
    isCaseInsensitiveFs = (await import("../src/features/folders/helper/folder.helper.js"))
      .isCaseInsensitiveFs;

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

    const reg = await apiJson<{ token: string }>("/auth/register", undefined, {
      method: "POST",
      body: JSON.stringify({
        username: "del_safety_owner",
        email: "del_safety@example.com",
        password: "safety_password_123",
      }),
    });
    assert.equal(reg.status, 201);
    token = reg.body.data!.token;

    const spaces = await apiJson<Array<{ id: string }>>("/spaces");
    spaceOneId = spaces.body.data![0]!.id;

    const secondSpace = await apiJson<{ id: string }>("/spaces", undefined, {
      method: "POST",
      body: JSON.stringify({ name: "Secondary Space" }),
    });
    assert.equal(secondSpace.status, 201);
    spaceTwoId = secondSpace.body.data!.id;
  });

  after(async () => {
    await ExploreRollupService?.shutdown();
    if (stopServer) await stopServer();
    if (closeQueues) await closeQueues();
    getRedisConnection?.().disconnect();
    sqlite?.close();
    rmSync(tempRoot, { recursive: true, force: true });
  });

  test("Deleting everything in root keeps root directory, non-media files, and archived/trashed items intact; root itself cannot be deleted", async () => {
    const rootPhotoActive = join(libMainRoot, "root_active.png");
    const rootPhotoArchived = join(libMainRoot, "root_archived.png");
    const rootNonMedia = join(libMainRoot, "readme.txt");
    const subPhoto = join(libMainRoot, "Vacations", "day1.png");

    writeTinyPng(rootPhotoActive);
    writeTinyPng(rootPhotoArchived);
    writeFileSync(rootNonMedia, "keep me");
    writeTinyPng(subPhoto);

    const libRes = await apiJson<{ id: string }>("/libraries", spaceOneId, {
      method: "POST",
      body: JSON.stringify({ name: "Main Root Lib", path: libMainRoot }),
    });
    assert.equal(libRes.status, 201);
    const libId = libRes.body.data!.id;
    await ScannerService.scanLibrary(libId);

    // Archive root_archived.png
    const initialBrowse = await apiJson<FolderBrowseResponse>(
      `/folders/browse?libraryId=${encodeURIComponent(libId)}`,
      spaceOneId
    );
    assert.equal(initialBrowse.status, 200);
    const archivedItem = initialBrowse.body.data!.media.find(
      (m) => m.filename === "root_archived.png"
    )!;
    assert.ok(archivedItem);

    assert.equal(
      (
        await apiJson(`/photos/${archivedItem.id}`, spaceOneId, {
          method: "PATCH",
          body: JSON.stringify({ isArchived: true }),
        })
      ).status,
      200
    );

    // 1. Attempting to delete the root directory itself must be rejected
    for (const badPath of [".", "Vacations/.."]) {
      const attempt = await apiJson("/folders/entries/delete", spaceOneId, {
        method: "POST",
        body: JSON.stringify({ libraryId: libId, folderPaths: [badPath] }),
      });
      assert.equal(attempt.status, 400, `Deleting root via "${badPath}" must return 400`);
    }
    assert.equal(existsSync(libMainRoot), true);

    // 2. Select all visible entries in root and delete them
    const browseBefore = await apiJson<FolderBrowseResponse>(
      `/folders/browse?libraryId=${encodeURIComponent(libId)}`,
      spaceOneId
    );
    assert.equal(browseBefore.status, 200);
    const allFolderPaths = browseBefore.body.data!.folders.map((f) => f.path);
    const allMediaIds = browseBefore.body.data!.media.map((m) => m.id);
    assert.deepEqual(allFolderPaths, ["Vacations"]);
    assert.equal(allMediaIds.length, 1, "Only active root photo is visible in File Manager");

    const delAll = await apiJson<DeleteEntriesResult>("/folders/entries/delete", spaceOneId, {
      method: "POST",
      body: JSON.stringify({
        libraryId: libId,
        folderPaths: allFolderPaths,
        mediaIds: allMediaIds,
      }),
    });
    assert.equal(delAll.status, 200);
    assert.equal(delAll.body.data!.deletedFoldersCount, 1);
    assert.equal(delAll.body.data!.deletedMediaCount, 2);

    // Root dir, non-media file, and archived photo remain safely on disk
    assert.equal(existsSync(libMainRoot), true, "Library root directory must survive");
    assert.equal(existsSync(rootNonMedia), true, "Root non-media file must survive");
    assert.equal(existsSync(rootPhotoArchived), true, "Archived photo in root must survive");
    assert.equal(existsSync(rootPhotoActive), false);
    assert.equal(existsSync(join(libMainRoot, "Vacations")), false);

    // Browsing the emptied root works cleanly
    const browseAfter = await apiJson<FolderBrowseResponse>(
      `/folders/browse?libraryId=${encodeURIComponent(libId)}`,
      spaceOneId
    );
    assert.equal(browseAfter.status, 200);
    assert.equal(browseAfter.body.data!.folders.length, 0);
    assert.equal(browseAfter.body.data!.media.length, 0);
  });

  test("External library overlap check fails upfront with 409 without partial DB/disk deletion", async () => {
    const sharedSubdir = join(libMainRoot, "SharedOverlap");
    const sharedPhoto = join(sharedSubdir, "shared.png");
    writeTinyPng(sharedPhoto);

    // Re-scan Space 1's main library so it indexes SharedOverlap/shared.png
    const libs1 = await apiJson<Array<{ id: string; path: string }>>("/libraries", spaceOneId);
    const lib1Id = libs1.body.data![0]!.id;
    await ScannerService.scanLibrary(lib1Id);

    // Register a library in Space 2 directly pointing at SharedOverlap
    const lib2Res = await apiJson<{ id: string }>("/libraries", spaceTwoId, {
      method: "POST",
      body: JSON.stringify({ name: "Space 2 Shared Lib", path: sharedSubdir }),
    });
    assert.equal(lib2Res.status, 201);
    await ScannerService.scanLibrary(lib2Res.body.data!.id);

    // Attempt to delete SharedOverlap from Space 1 -> must fail 409 upfront
    const delConflict = await apiJson("/folders/entries/delete", spaceOneId, {
      method: "POST",
      body: JSON.stringify({
        libraryId: lib1Id,
        folderPaths: ["SharedOverlap"],
      }),
    });
    assert.equal(delConflict.status, 409);

    // Verify zero partial mutation: disk file and Space 1 DB record must BOTH still exist
    assert.equal(existsSync(sharedPhoto), true, "Shared disk file must not be removed");
    const checkSpace1 = await apiJson<FolderBrowseResponse>(
      `/folders/browse?libraryId=${encodeURIComponent(lib1Id)}&path=SharedOverlap`,
      spaceOneId
    );
    assert.equal(checkSpace1.status, 200);
    assert.equal(
      checkSpace1.body.data!.media.length,
      1,
      "Space 1 DB media record must remain intact after upfront 409 rejection"
    );
  });

  test("Read-only directory returns 403 Forbidden instead of false success or misleading 409", async (t) => {
    if (process.platform === "win32" || process.getuid?.() === 0) {
      t.skip("POSIX non-root chmod test skipped on Windows or root user");
      return;
    }

    const roSubdir = join(libMainRoot, "ReadOnlyBox");
    const roFile = join(roSubdir, "locked.png");
    writeTinyPng(roFile);

    const libs1 = await apiJson<Array<{ id: string }>>("/libraries", spaceOneId);
    const lib1Id = libs1.body.data![0]!.id;
    await ScannerService.scanLibrary(lib1Id);

    const browseRo = await apiJson<FolderBrowseResponse>(
      `/folders/browse?libraryId=${encodeURIComponent(lib1Id)}&path=ReadOnlyBox`,
      spaceOneId
    );
    assert.equal(browseRo.status, 200);
    const lockedId = browseRo.body.data!.media[0]!.id;

    // Make folder read-only (no write bit -> unlink inside fails with EACCES)
    chmodSync(roSubdir, 0o555);
    try {
      const delStandalone = await apiJson("/folders/entries/delete", spaceOneId, {
        method: "POST",
        body: JSON.stringify({ libraryId: lib1Id, mediaIds: [lockedId] }),
      });
      assert.equal(
        delStandalone.status,
        403,
        "Standalone delete in read-only dir must return 403 instead of false 200"
      );

      const delFolder = await apiJson("/folders/entries/delete", spaceOneId, {
        method: "POST",
        body: JSON.stringify({ libraryId: lib1Id, folderPaths: ["ReadOnlyBox"] }),
      });
      assert.equal(
        delFolder.status,
        403,
        "Folder delete with EACCES media must return 403 instead of misleading 409"
      );
      assert.equal(existsSync(roFile), true);
    } finally {
      chmodSync(roSubdir, 0o755);
    }
  });

  test("Case-sensitive Linux filesystem does not cross-delete differently cased sibling folders", async (t) => {
    if (isCaseInsensitiveFs()) {
      t.skip("Case-sensitive sibling folder test only applies on case-sensitive filesystems (Linux)");
      return;
    }

    const upperPhoto = join(libCaseRoot, "Work", "sub", "upper.png");
    const lowerPhoto = join(libCaseRoot, "work", "sub", "lower.png");
    writeTinyPng(upperPhoto);
    writeTinyPng(lowerPhoto);

    const libRes = await apiJson<{ id: string }>("/libraries", spaceOneId, {
      method: "POST",
      body: JSON.stringify({ name: "Case Sensitivity Lib", path: libCaseRoot }),
    });
    assert.equal(libRes.status, 201);
    const caseLibId = libRes.body.data!.id;
    await ScannerService.scanLibrary(caseLibId);

    const delUpper = await apiJson<DeleteEntriesResult>("/folders/entries/delete", spaceOneId, {
      method: "POST",
      body: JSON.stringify({ libraryId: caseLibId, folderPaths: ["Work"] }),
    });
    assert.equal(delUpper.status, 200);
    assert.equal(delUpper.body.data!.deletedMediaCount, 1);
    assert.equal(existsSync(upperPhoto), false);
    assert.equal(existsSync(lowerPhoto), true, "Lowercase sibling folder file must remain untouched");

    const checkLower = await apiJson<FolderBrowseResponse>(
      `/folders/browse?libraryId=${encodeURIComponent(caseLibId)}&path=work/sub`,
      spaceOneId
    );
    assert.equal(checkLower.status, 200);
    assert.equal(checkLower.body.data!.media.length, 1);
  });

  test("Chunked batch delete cleanly removes 450 standalone media files in a single request", async () => {
    const totalFiles = 450;
    for (let i = 0; i < totalFiles; i++) {
      writeTinyPng(join(libBulkRoot, `bulk_${String(i).padStart(4, "0")}.png`));
    }

    const libRes = await apiJson<{ id: string }>("/libraries", spaceOneId, {
      method: "POST",
      body: JSON.stringify({ name: "Bulk Delete Lib", path: libBulkRoot }),
    });
    assert.equal(libRes.status, 201);
    const bulkLibId = libRes.body.data!.id;
    await ScannerService.scanLibrary(bulkLibId);

    // Collect all 450 IDs across paginated browse calls
    const allIds: string[] = [];
    let cursor: string | undefined;
    do {
      const qs = new URLSearchParams({ libraryId: bulkLibId, limit: "200" });
      if (cursor) qs.set("cursor", cursor);
      const page = await apiJson<FolderBrowseResponse>(
        `/folders/browse?${qs.toString()}`,
        spaceOneId
      );
      assert.equal(page.status, 200);
      for (const m of page.body.data!.media) allIds.push(m.id);
      cursor = page.body.data!.nextCursor ?? undefined;
    } while (cursor);

    assert.equal(allIds.length, totalFiles);

    // Delete all 450 in one request (> 400 chunk threshold)
    const delRes = await apiJson<DeleteEntriesResult>("/folders/entries/delete", spaceOneId, {
      method: "POST",
      body: JSON.stringify({ libraryId: bulkLibId, mediaIds: allIds }),
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.data!.deletedMediaCount, totalFiles);
    assert.equal(delRes.body.data!.deletedMediaIds.length, totalFiles);
    assert.equal(existsSync(libBulkRoot), true, "Root directory must remain after deleting all 450 files");

    const afterBrowse = await apiJson<FolderBrowseResponse>(
      `/folders/browse?libraryId=${encodeURIComponent(bulkLibId)}`,
      spaceOneId
    );
    assert.equal(afterBrowse.status, 200);
    assert.equal(afterBrowse.body.data!.media.length, 0);
  });
}
