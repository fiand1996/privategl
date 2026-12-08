import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";
import {
  MoveConflictStrategy,
  SpaceRole,
  UserRole,
  type CopyEntriesResult,
  type DeleteEntriesResult,
  type FolderBrowseResponse,
  type MoveEntriesResult,
  type RenameFileResult,
  type RenameFolderResult,
  type UpdateEntriesMetadataResult,
} from "@repo/contracts";

const tempRoot = mkdtempSync(join(tmpdir(), "privategl-folder-fm-"));
const dbPath = join(tempRoot, "data", "app.db");
const libOneRoot = join(tempRoot, "lib-one");
const libTwoRoot = join(tempRoot, "lib-two");

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = dbPath;
process.env.REDIS_URL = "redis://127.0.0.1:6399";
process.env.ENABLE_SWAGGER = "false";
process.env.JWT_SECRET = "test_secret_folder_fm_1234567890";

async function createSamplePng(
  destPath: string,
  rgb: { r: number; g: number; b: number }
): Promise<void> {
  mkdirSync(resolve(destPath, ".."), { recursive: true });
  await sharp({
    create: {
      width: 32,
      height: 24,
      channels: 3,
      background: rgb,
    },
  })
    .png()
    .toFile(destPath);
}

describeFolderFileManagerSuite();

function describeFolderFileManagerSuite(): void {
  let serverUrl = "";
  let stopServer: (() => Promise<void>) | null = null;
  let ownerToken = "";
  let editorToken = "";
  let spaceId = "";
  let libOneId = "";
  let libTwoId = "";

  let sqlite: typeof import("../src/common/db/index.js").sqlite;
  let db: typeof import("../src/common/db/index.js").db;
  let eq: typeof import("drizzle-orm").eq;
  let libraries: typeof import("../src/features/libraries/schema/library.schema.js").libraries;
  let mediaItems: typeof import("../src/features/photos/schema/photo.schema.js").mediaItems;
  let spaceMembers: typeof import("../src/features/spaces/schema/space.schema.js").spaceMembers;
  let ScannerService: typeof import("../src/features/libraries/service/scanner.service.js").ScannerService;
  let getRedisConnection: typeof import("../src/common/queue/index.js").getRedisConnection;
  let closeQueues: (() => Promise<void>) | null = null;

  async function apiJson<T>(
    path: string,
    token: string,
    activeSpaceId?: string,
    init: RequestInit = {}
  ): Promise<{
    status: number;
    body: {
      success?: boolean;
      data?: T;
      error?: {
        code?: string;
        message?: string;
        details?: Record<string, unknown>;
      };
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
    const parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    return { status: res.status, body: parsed as ReturnType<typeof JSON.parse> };
  }

  before(async () => {
    mkdirSync(join(tempRoot, "data"), { recursive: true });
    await createSamplePng(join(libOneRoot, "Trip", "sunset.png"), { r: 240, g: 120, b: 80 });
    await createSamplePng(join(libOneRoot, "Trip", "Day 1", "beach.png"), {
      r: 80,
      g: 180,
      b: 240,
    });
    await createSamplePng(join(libOneRoot, "Trip-2026", "keepme.png"), {
      r: 120,
      g: 220,
      b: 120,
    });
    mkdirSync(join(libOneRoot, "Archive"), { recursive: true });
    mkdirSync(join(libTwoRoot, "Target"), { recursive: true });

    const dbMod = await import("../src/common/db/index.js");
    sqlite = dbMod.sqlite;
    db = dbMod.db;
    dbMod.runMigrations();

    const { SearchIndexService } = await import(
      "../src/features/photos/service/search-index.service.js"
    );
    SearchIndexService.ensureFtsSchema();

    ({ eq } = await import("drizzle-orm"));
    ({ libraries } = await import("../src/features/libraries/schema/library.schema.js"));
    ({ mediaItems } = await import("../src/features/photos/schema/photo.schema.js"));
    ({ spaceMembers } = await import("../src/features/spaces/schema/space.schema.js"));
    ({ ScannerService } = await import(
      "../src/features/libraries/service/scanner.service.js"
    ));

    const queueMod = await import("../src/common/queue/index.js");
    getRedisConnection = queueMod.getRedisConnection;
    queueMod.thumbnailQueue.addBulk = (async () => {
      throw new Error("Redis disabled in standalone test");
    }) as typeof queueMod.thumbnailQueue.addBulk;
    queueMod.thumbnailQueue.add = (async () => {
      throw new Error("Redis disabled in standalone test");
    }) as typeof queueMod.thumbnailQueue.add;
    queueMod.getRedisConnection().on("error", () => {});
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

    const reg = await apiJson<{ token: string }>("/auth/register", "", undefined, {
      method: "POST",
      body: JSON.stringify({
        username: "fm_owner",
        email: "fm_owner@example.com",
        password: "owner_password_123",
      }),
    });
    assert.equal(reg.status, 201);
    ownerToken = reg.body.data!.token;

    const spacesRes = await apiJson<{ id: string }[]>("/spaces", ownerToken);
    assert.equal(spacesRes.status, 200);
    spaceId = spacesRes.body.data![0]!.id;

    // Create a second non-owner Space member (Editor) to verify RBAC enforcement
    const createEditor = await apiJson<{ id: string }>("/users", ownerToken, undefined, {
      method: "POST",
      body: JSON.stringify({
        username: "fm_editor",
        email: "fm_editor@example.com",
        password: "editor_password_123",
        role: UserRole.USER,
      }),
    });
    assert.equal(createEditor.status, 201);

    db.insert(spaceMembers)
      .values({
        spaceId,
        userId: createEditor.body.data!.id,
        role: SpaceRole.EDITOR,
      })
      .run();

    const editorLogin = await apiJson<{ token: string }>("/auth/login", "", undefined, {
      method: "POST",
      body: JSON.stringify({
        username: "fm_editor",
        password: "editor_password_123",
      }),
    });
    assert.equal(editorLogin.status, 200);
    editorToken = editorLogin.body.data!.token;

    const lib1 = await apiJson<{ id: string }>("/libraries", ownerToken, spaceId, {
      method: "POST",
      body: JSON.stringify({ name: "Primary", path: libOneRoot }),
    });
    assert.equal(lib1.status, 201);
    libOneId = lib1.body.data!.id;

    const lib2 = await apiJson<{ id: string }>("/libraries", ownerToken, spaceId, {
      method: "POST",
      body: JSON.stringify({ name: "Secondary", path: libTwoRoot }),
    });
    assert.equal(lib2.status, 201);
    libTwoId = lib2.body.data!.id;

    await ScannerService.scanLibrary(libOneId);
    await ScannerService.scanLibrary(libTwoId);
  });

  after(async () => {
    if (stopServer) await stopServer();
    if (closeQueues) await closeQueues();
    try {
      getRedisConnection?.().disconnect();
    } catch {
      // ignore offline disconnect errors
    }
    sqlite?.close();
    rmSync(tempRoot, { recursive: true, force: true });
  });

  test("renames media files safely while preserving IDs and FTS index, and enforces extensions/RBAC", async () => {
    const browse = await apiJson<FolderBrowseResponse>(
      `/folders/browse?libraryId=${libOneId}&path=${encodeURIComponent("Trip/Day 1")}`,
      ownerToken,
      spaceId
    );
    assert.equal(browse.status, 200);
    const beachItem = browse.body.data!.media.find((m) => m.filename === "beach.png");
    assert.ok(beachItem);

    // Editor cannot rename
    const forbidden = await apiJson(
      "/folders/file/rename",
      editorToken,
      spaceId,
      {
        method: "PATCH",
        body: JSON.stringify({
          libraryId: libOneId,
          mediaId: beachItem.id,
          newFilename: "cove.png",
        }),
      }
    );
    assert.equal(forbidden.status, 403);

    // Mismatched video extension rejected
    const badExt = await apiJson(
      "/folders/file/rename",
      ownerToken,
      spaceId,
      {
        method: "PATCH",
        body: JSON.stringify({
          libraryId: libOneId,
          mediaId: beachItem.id,
          newFilename: "beach.mp4",
        }),
      }
    );
    assert.equal(badExt.status, 400);

    // Valid rename preserves ID and updates FTS5
    const renamed = await apiJson<RenameFileResult>(
      "/folders/file/rename",
      ownerToken,
      spaceId,
      {
        method: "PATCH",
        body: JSON.stringify({
          libraryId: libOneId,
          mediaId: beachItem.id,
          newFilename: "cove_sunrise.png",
        }),
      }
    );
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.data!.item.id, beachItem.id);
    assert.equal(renamed.body.data!.item.filename, "cove_sunrise.png");
    assert.equal(renamed.body.data!.previousFilename, "beach.png");
    assert.ok(existsSync(join(libOneRoot, "Trip", "Day 1", "cove_sunrise.png")));
    assert.equal(existsSync(join(libOneRoot, "Trip", "Day 1", "beach.png")), false);

    // Case-only rename works on case-insensitive & case-sensitive FS alike
    const caseRenamed = await apiJson<RenameFileResult>(
      "/folders/file/rename",
      ownerToken,
      spaceId,
      {
        method: "PATCH",
        body: JSON.stringify({
          libraryId: libOneId,
          mediaId: beachItem.id,
          newFilename: "COVE_SUNRISE.png",
        }),
      }
    );
    assert.equal(caseRenamed.status, 200);
    assert.equal(caseRenamed.body.data!.item.filename, "COVE_SUNRISE.png");

    // FTS query matches new filename
    const timeline = await apiJson<{
      groups: { items: { id: string }[] }[];
    }>(
      `/photos/timeline?q=COVE_SUNRISE`,
      ownerToken,
      spaceId
    );
    assert.equal(timeline.status, 200);
    const matchingItems = timeline.body.data!.groups.flatMap((g) => g.items);
    assert.ok(matchingItems.some((item) => item.id === beachItem.id));
  });

  test("copies media items with SKIP/RENAME conflict strategies and updates target library counts", async () => {
    const browse = await apiJson<FolderBrowseResponse>(
      `/folders/browse?libraryId=${libOneId}&path=Trip`,
      ownerToken,
      spaceId
    );
    const sunsetItem = browse.body.data!.media.find((m) => m.filename === "sunset.png");
    assert.ok(sunsetItem);

    const firstCopy = await apiJson<CopyEntriesResult>(
      "/folders/entries/copy",
      ownerToken,
      spaceId,
      {
        method: "POST",
        body: JSON.stringify({
          sourceLibraryId: libOneId,
          mediaIds: [sunsetItem.id],
          targetLibraryId: libTwoId,
          targetPath: "Target",
          conflictStrategy: MoveConflictStrategy.RENAME,
        }),
      }
    );
    assert.equal(firstCopy.status, 200);
    assert.equal(firstCopy.body.data!.copiedMediaCount, 1);
    assert.equal(firstCopy.body.data!.copiedFoldersCount, 0);
    assert.ok(existsSync(join(libTwoRoot, "Target", "sunset.png")));

    // Second copy with SKIP skips existing file
    const skipCopy = await apiJson<CopyEntriesResult>(
      "/folders/entries/copy",
      ownerToken,
      spaceId,
      {
        method: "POST",
        body: JSON.stringify({
          sourceLibraryId: libOneId,
          mediaIds: [sunsetItem.id],
          targetLibraryId: libTwoId,
          targetPath: "Target",
          conflictStrategy: MoveConflictStrategy.SKIP,
        }),
      }
    );
    assert.equal(skipCopy.status, 200);
    assert.equal(skipCopy.body.data!.skippedCount, 1);
    assert.equal(skipCopy.body.data!.copiedMediaCount, 0);

    // Third copy with RENAME creates unique filename
    const renameCopy = await apiJson<CopyEntriesResult>(
      "/folders/entries/copy",
      ownerToken,
      spaceId,
      {
        method: "POST",
        body: JSON.stringify({
          sourceLibraryId: libOneId,
          mediaIds: [sunsetItem.id],
          targetLibraryId: libTwoId,
          targetPath: "Target",
          conflictStrategy: MoveConflictStrategy.RENAME,
        }),
      }
    );
    assert.equal(renameCopy.status, 200);
    assert.equal(renameCopy.body.data!.copiedMediaCount, 1);
    assert.ok(existsSync(join(libTwoRoot, "Target", "sunset (1).png")));

    const lib2Row = db.select().from(libraries).where(eq(libraries.id, libTwoId)).get();
    assert.equal(lib2Row?.itemCount, 2);
  });

  test("renames and moves folders recursively while preserving sibling prefix isolation and blocking self-descendant moves", async () => {
    const keepSiblingBefore = db
      .select()
      .from(mediaItems)
      .where(eq(mediaItems.filename, "keepme.png"))
      .get();
    assert.ok(keepSiblingBefore);

    // Rename "Trip" -> "Holiday"
    const renameRes = await apiJson<RenameFolderResult>(
      "/folders/rename",
      ownerToken,
      spaceId,
      {
        method: "PATCH",
        body: JSON.stringify({
          libraryId: libOneId,
          path: "Trip",
          newName: "Holiday",
        }),
      }
    );
    assert.equal(renameRes.status, 200);
    assert.equal(renameRes.body.data!.newPath, "Holiday");
    assert.equal(renameRes.body.data!.updatedMediaCount, 2);
    assert.ok(existsSync(join(libOneRoot, "Holiday", "Day 1", "COVE_SUNRISE.png")));

    // Sibling folder "Trip-2026" must be completely untouched
    const keepSiblingAfter = db
      .select()
      .from(mediaItems)
      .where(eq(mediaItems.id, keepSiblingBefore.id))
      .get();
    assert.equal(keepSiblingAfter?.relativePath, keepSiblingBefore.relativePath);
    assert.equal(keepSiblingAfter?.directoryPath, keepSiblingBefore.directoryPath);

    // Self/descendant move is blocked
    const selfMove = await apiJson(
      "/folders/entries/move",
      ownerToken,
      spaceId,
      {
        method: "POST",
        body: JSON.stringify({
          sourceLibraryId: libOneId,
          folderPaths: ["Holiday"],
          targetLibraryId: libOneId,
          targetPath: "Holiday/Day 1",
        }),
      }
    );
    assert.equal(selfMove.status, 400);

    // Case-only folder rename "Holiday" -> "holiday"
    const caseRename = await apiJson<RenameFolderResult>(
      "/folders/rename",
      ownerToken,
      spaceId,
      {
        method: "PATCH",
        body: JSON.stringify({
          libraryId: libOneId,
          path: "Holiday",
          newName: "holiday",
        }),
      }
    );
    assert.equal(caseRename.status, 200);
    assert.equal(caseRename.body.data!.name, "holiday");

    // Move "holiday" into "Archive/" inside libOne
    const moveInside = await apiJson<MoveEntriesResult>(
      "/folders/entries/move",
      ownerToken,
      spaceId,
      {
        method: "POST",
        body: JSON.stringify({
          sourceLibraryId: libOneId,
          folderPaths: ["holiday"],
          targetLibraryId: libOneId,
          targetPath: "Archive",
        }),
      }
    );
    assert.equal(moveInside.status, 200);
    assert.equal(moveInside.body.data!.movedFoldersCount, 1);
    assert.equal(moveInside.body.data!.movedMediaCount, 2);
    assert.ok(
      existsSync(join(libOneRoot, "Archive", "holiday", "Day 1", "COVE_SUNRISE.png"))
    );

    // Move "Archive/holiday" across libraries into libTwo root
    const moveCross = await apiJson<MoveEntriesResult>(
      "/folders/entries/move",
      ownerToken,
      spaceId,
      {
        method: "POST",
        body: JSON.stringify({
          sourceLibraryId: libOneId,
          folderPaths: ["Archive/holiday"],
          targetLibraryId: libTwoId,
          targetPath: "",
        }),
      }
    );
    assert.equal(moveCross.status, 200);
    assert.equal(moveCross.body.data!.movedFoldersCount, 1);
    assert.equal(moveCross.body.data!.movedMediaCount, 2);
    assert.ok(existsSync(join(libTwoRoot, "holiday", "Day 1", "COVE_SUNRISE.png")));

    const lib1Row = db.select().from(libraries).where(eq(libraries.id, libOneId)).get();
    const lib2Row = db.select().from(libraries).where(eq(libraries.id, libTwoId)).get();
    assert.equal(lib1Row?.itemCount, 1); // Only Trip-2026/keepme.png left in libOne
    assert.equal(lib2Row?.itemCount, 4); // 2 copied in Target + 2 moved in holiday
  });

  test("deletes non-empty folders recursively with non-media file safety confirmation and blocks root deletion", async () => {
    // Reject deleting the library root directory (both empty string via DTO 422 and "." via path guard 400)
    const emptyRootDelete = await apiJson(
      "/folders/entries/delete",
      ownerToken,
      spaceId,
      {
        method: "POST",
        body: JSON.stringify({
          libraryId: libTwoId,
          folderPaths: [""],
        }),
      }
    );
    assert.equal(emptyRootDelete.status, 422);

    const dotRootDelete = await apiJson(
      "/folders/entries/delete",
      ownerToken,
      spaceId,
      {
        method: "POST",
        body: JSON.stringify({
          libraryId: libTwoId,
          folderPaths: ["."],
        }),
      }
    );
    assert.equal(dotRootDelete.status, 400);

    // Add a non-media file inside holiday/Day 1
    writeFileSync(join(libTwoRoot, "holiday", "Day 1", "notes.txt"), "important notes");

    // Recursive delete pauses with 409 when non-media file is detected without deleteNonMedia=true
    const blockedNonMedia = await apiJson(
      "/folders/entries/delete",
      ownerToken,
      spaceId,
      {
        method: "POST",
        body: JSON.stringify({
          libraryId: libTwoId,
          folderPaths: ["holiday"],
          deleteNonMedia: false,
        }),
      }
    );
    assert.equal(blockedNonMedia.status, 409);
    assert.equal(blockedNonMedia.body.error?.details?.nonMediaFilesCount, 1);
    assert.ok(existsSync(join(libTwoRoot, "holiday", "Day 1", "notes.txt")));

    // Confirmed recursive delete removes media, subfolders, non-media file, and DB rows
    const deleted = await apiJson<DeleteEntriesResult>(
      "/folders/entries/delete",
      ownerToken,
      spaceId,
      {
        method: "POST",
        body: JSON.stringify({
          libraryId: libTwoId,
          folderPaths: ["holiday"],
          deleteNonMedia: true,
        }),
      }
    );
    assert.equal(deleted.status, 200);
    assert.equal(deleted.body.data!.deletedFoldersCount, 2); // holiday + holiday/Day 1
    assert.deepEqual(deleted.body.data!.deletedFolderPaths, ["holiday"]);
    assert.equal(deleted.body.data!.deletedMediaCount, 2);
    assert.equal(deleted.body.data!.deletedNonMediaCount, 1);
    assert.equal(existsSync(join(libTwoRoot, "holiday")), false);

    const lib2Row = db.select().from(libraries).where(eq(libraries.id, libTwoId)).get();
    assert.equal(lib2Row?.itemCount, 2); // Only the 2 copied files in Target remain
  });

  test("handles unified batch entries copy, download-zip, move (with nested dedupe), and delete", async () => {
    // Prepare fresh batch fixtures: standalone root file in libTwo + subfolder inside Target
    await createSamplePng(join(libTwoRoot, "root_standalone.png"), { r: 20, g: 200, b: 180 });
    await createSamplePng(join(libTwoRoot, "Target", "Nested", "deep.png"), {
      r: 220,
      g: 60,
      b: 140,
    });
    await ScannerService.scanLibrary(libTwoId);

    const browseRoot2 = await apiJson<FolderBrowseResponse>(
      `/folders/browse?libraryId=${libTwoId}&path=`,
      ownerToken,
      spaceId
    );
    const rootMedia = browseRoot2.body.data!.media.find(
      (m) => m.filename === "root_standalone.png"
    );
    assert.ok(rootMedia);

    const browseTarget = await apiJson<FolderBrowseResponse>(
      `/folders/browse?libraryId=${libTwoId}&path=Target`,
      ownerToken,
      spaceId
    );
    const targetSunset = browseTarget.body.data!.media.find(
      (m) => m.filename === "sunset.png"
    );
    assert.ok(targetSunset);

    // 1. Batch Copy: copy "Target" folder + standalone file from libTwo into libOne/Archive
    const copyRes = await apiJson<CopyEntriesResult>(
      "/folders/entries/copy",
      ownerToken,
      spaceId,
      {
        method: "POST",
        body: JSON.stringify({
          sourceLibraryId: libTwoId,
          folderPaths: ["Target", "Target/Nested"], // Nested should be deduped automatically!
          mediaIds: [rootMedia.id, targetSunset.id], // targetSunset inside Target should be deduped!
          targetLibraryId: libOneId,
          targetPath: "Archive",
        }),
      }
    );
    assert.equal(copyRes.status, 200);
    assert.equal(copyRes.body.data!.copiedFoldersCount, 1);
    assert.equal(copyRes.body.data!.copiedMediaCount, 4); // 3 inside Target + 1 root_standalone.png
    assert.ok(existsSync(join(libOneRoot, "Archive", "Target", "Nested", "deep.png")));
    assert.ok(existsSync(join(libOneRoot, "Archive", "root_standalone.png")));

    // 2. Unified ZIP download of mixed folder + file (testing URL-encoded form POST like browser form)
    const zipBody = new URLSearchParams({
      libraryId: libTwoId,
      folderPaths: JSON.stringify(["Target"]),
      mediaIds: JSON.stringify([rootMedia.id]),
      archiveName: "bundle-test",
    });
    const zipRes = await fetch(`${serverUrl}/folders/entries/download-zip`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        "X-Space-Id": spaceId,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: zipBody.toString(),
    });
    assert.equal(zipRes.status, 200);
    assert.match(zipRes.headers.get("content-type") ?? "", /application\/zip/);
    const zipBuf = Buffer.from(await zipRes.arrayBuffer());
    assert.equal(zipBuf.subarray(0, 2).toString("utf8"), "PK");

    // 3. Batch Move: move libTwo/Target + rootMedia into libTwo/MovedBundle (with targetSunset dedupe)
    mkdirSync(join(libTwoRoot, "MovedBundle"), { recursive: true });
    const moveRes = await apiJson<MoveEntriesResult>(
      "/folders/entries/move",
      ownerToken,
      spaceId,
      {
        method: "POST",
        body: JSON.stringify({
          sourceLibraryId: libTwoId,
          folderPaths: ["Target", "Target/Nested"],
          mediaIds: [rootMedia.id, targetSunset.id],
          targetLibraryId: libTwoId,
          targetPath: "MovedBundle",
        }),
      }
    );
    assert.equal(moveRes.status, 200);
    assert.equal(moveRes.body.data!.movedFoldersCount, 1);
    assert.equal(moveRes.body.data!.movedMediaCount, 4);
    assert.ok(
      existsSync(join(libTwoRoot, "MovedBundle", "Target", "Nested", "deep.png"))
    );
    assert.ok(existsSync(join(libTwoRoot, "MovedBundle", "root_standalone.png")));

    // 4. Batch Delete: upfront non-media guard across folders prevents partial deletion
    writeFileSync(
      join(libOneRoot, "Archive", "Target", "readme.txt"),
      "do not wipe silently"
    );
    const browseArchive = await apiJson<FolderBrowseResponse>(
      `/folders/browse?libraryId=${libOneId}&path=Archive`,
      ownerToken,
      spaceId
    );
    const copiedRootMedia = browseArchive.body.data!.media.find(
      (m) => m.filename === "root_standalone.png"
    );
    assert.ok(copiedRootMedia);

    const blockedDelete = await apiJson(
      "/folders/entries/delete",
      ownerToken,
      spaceId,
      {
        method: "POST",
        body: JSON.stringify({
          libraryId: libOneId,
          folderPaths: ["Archive/Target"],
          mediaIds: [copiedRootMedia.id],
          deleteNonMedia: false,
        }),
      }
    );
    assert.equal(blockedDelete.status, 409);
    // Standalone file MUST still survive because pre-check aborted before deleting anything!
    assert.ok(existsSync(join(libOneRoot, "Archive", "root_standalone.png")));

    const confirmedDelete = await apiJson<DeleteEntriesResult>(
      "/folders/entries/delete",
      ownerToken,
      spaceId,
      {
        method: "POST",
        body: JSON.stringify({
          libraryId: libOneId,
          folderPaths: ["Archive/Target"],
          mediaIds: [copiedRootMedia.id],
          deleteNonMedia: true,
        }),
      }
    );
    assert.equal(confirmedDelete.status, 200);
    assert.equal(confirmedDelete.body.data!.deletedMediaCount, 4);
    assert.equal(confirmedDelete.body.data!.deletedNonMediaCount, 1);
    assert.equal(existsSync(join(libOneRoot, "Archive", "Target")), false);
    assert.equal(existsSync(join(libOneRoot, "Archive", "root_standalone.png")), false);
  });

  test("recursively updates favorite, rating, people, and tags across selected folders and files (Editor allowed)", async () => {
    const personRes = await apiJson<{ id: string }>("/people", ownerToken, spaceId, {
      method: "POST",
      body: JSON.stringify({ name: "Budi" }),
    });
    assert.equal(personRes.status, 201);
    const personId = personRes.body.data!.id;

    const tagRes = await apiJson<{ id: string }>("/tags", ownerToken, spaceId, {
      method: "POST",
      body: JSON.stringify({ name: "trip-highlights" }),
    });
    assert.equal(tagRes.status, 201);
    const tagId = tagRes.body.data!.id;

    const browseMoved = await apiJson<FolderBrowseResponse>(
      `/folders/browse?libraryId=${libTwoId}&path=MovedBundle`,
      editorToken,
      spaceId
    );
    const standalone = browseMoved.body.data!.media.find(
      (m) => m.filename === "root_standalone.png"
    );
    assert.ok(standalone);

    // Reject empty metadata payload
    const emptyMutation = await apiJson(
      "/folders/entries/metadata",
      editorToken,
      spaceId,
      {
        method: "POST",
        body: JSON.stringify({
          libraryId: libTwoId,
          folderPaths: ["MovedBundle/Target"],
        }),
      }
    );
    assert.equal(emptyMutation.status, 400);

    // Editor can recursively organize folder + nested subfolder (deduped) + standalone file
    const organizeRes = await apiJson<UpdateEntriesMetadataResult>(
      "/folders/entries/metadata",
      editorToken,
      spaceId,
      {
        method: "POST",
        body: JSON.stringify({
          libraryId: libTwoId,
          folderPaths: ["MovedBundle/Target", "MovedBundle/Target/Nested"],
          mediaIds: [standalone.id],
          isFavorite: true,
          rating: 5,
          peopleToAdd: [personId],
          tagsToAdd: [tagId],
        }),
      }
    );
    assert.equal(organizeRes.status, 200);
    assert.equal(organizeRes.body.data!.affectedFoldersCount, 1);
    assert.equal(organizeRes.body.data!.updatedCount, 4); // 3 recursively in Target + 1 standalone

    // Verify deeply nested file received favorite + rating
    const deepRow = db
      .select()
      .from(mediaItems)
      .where(eq(mediaItems.filename, "deep.png"))
      .get();
    assert.ok(deepRow);
    assert.equal(deepRow.isFavorite, true);
    assert.equal(deepRow.rating, 5);
  });
}
