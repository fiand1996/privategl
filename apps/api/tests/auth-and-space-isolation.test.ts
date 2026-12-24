import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";
import { SpaceRole, UserRole } from "@repo/contracts";

const tempRoot = mkdtempSync(join(tmpdir(), "privategl-auth-space-"));
const dbPath = join(tempRoot, "data", "app.db");
const libARoot = join(tempRoot, "lib-space-a");

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = dbPath;
process.env.REDIS_URL = "redis://127.0.0.1:6399";
process.env.ENABLE_SWAGGER = "false";
process.env.JWT_SECRET = "test_secret_auth_space_1234567890";

async function createPng(destPath: string, rgb: { r: number; g: number; b: number }): Promise<void> {
  mkdirSync(resolve(destPath, ".."), { recursive: true });
  await sharp({
    create: { width: 32, height: 24, channels: 3, background: rgb },
  })
    .png()
    .toFile(destPath);
}

describeAuthAndSpaceIsolationSuite();

function describeAuthAndSpaceIsolationSuite(): void {
  let serverUrl = "";
  let stopServer: (() => Promise<void>) | null = null;
  let closeQueues: (() => Promise<void>) | null = null;

  let ownerToken = "";
  let memberUserId = "";
  let memberToken = "";
  let outsiderToken = "";

  let spaceAId = "";
  let spaceCId = "";
  let libAId = "";
  let mediaAId = "";
  let mediaADiskPath = "";
  let albumAId = "";
  let tagAId = "";
  let personAId = "";

  let sqlite: typeof import("../src/common/db/index.js").sqlite;
  let db: typeof import("../src/common/db/index.js").db;
  let and: typeof import("drizzle-orm").and;
  let eq: typeof import("drizzle-orm").eq;
  let spaceMembers: typeof import("../src/features/spaces/schema/space.schema.js").spaceMembers;
  let userSessions: typeof import("../src/features/auth/schema/auth.schema.js").userSessions;
  let ScannerService: typeof import("../src/features/libraries/service/scanner.service.js").ScannerService;
  let ExploreRollupService: typeof import("../src/features/explore/service/explore-rollup.service.js").ExploreRollupService;
  let getRedisConnection: typeof import("../src/common/queue/index.js").getRedisConnection;

  async function apiRequest<T>(
    path: string,
    opts: {
      token?: string;
      apiKey?: string;
      spaceId?: string;
      init?: RequestInit;
    } = {}
  ): Promise<{
    status: number;
    headers: Headers;
    body: {
      success?: boolean;
      data?: T;
      error?: { code?: string; message?: string };
    };
  }> {
    const headers = new Headers(opts.init?.headers);
    if (opts.token) headers.set("Authorization", `Bearer ${opts.token}`);
    if (opts.apiKey) headers.set("X-API-Key", opts.apiKey);
    if (opts.spaceId) headers.set("X-Space-Id", opts.spaceId);
    if (
      opts.init?.body &&
      typeof opts.init.body === "string" &&
      !headers.has("Content-Type")
    ) {
      headers.set("Content-Type", "application/json");
    }
    const res = await fetch(`${serverUrl}${path}`, { ...opts.init, headers });
    const text = await res.text();
    const parsed = text
      ? (JSON.parse(text) as {
          success?: boolean;
          data?: T;
          error?: { code?: string; message?: string };
        })
      : {};
    return { status: res.status, headers: res.headers, body: parsed };
  }

  before(async () => {
    mkdirSync(join(tempRoot, "data"), { recursive: true });
    mediaADiskPath = join(libARoot, "Private", "secret.png");
    await createPng(mediaADiskPath, { r: 210, g: 80, b: 95 });

    const dbMod = await import("../src/common/db/index.js");
    sqlite = dbMod.sqlite;
    db = dbMod.db;
    dbMod.runMigrations();

    const { SearchIndexService } = await import(
      "../src/features/photos/service/search-index.service.js"
    );
    SearchIndexService.ensureFtsSchema();

    const drizzleMod = await import("drizzle-orm");
    and = drizzleMod.and;
    eq = drizzleMod.eq;

    const spaceSchemaMod = await import("../src/features/spaces/schema/space.schema.js");
    spaceMembers = spaceSchemaMod.spaceMembers;

    const authSchemaMod = await import("../src/features/auth/schema/auth.schema.js");
    userSessions = authSchemaMod.userSessions;

    const scannerMod = await import("../src/features/libraries/service/scanner.service.js");
    ScannerService = scannerMod.ScannerService;

    const rollupMod = await import("../src/features/explore/service/explore-rollup.service.js");
    ExploreRollupService = rollupMod.ExploreRollupService;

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
  });

  after(async () => {
    await ExploreRollupService?.shutdown();
    if (stopServer) await stopServer();
    if (closeQueues) await closeQueues();
    getRedisConnection?.().disconnect();
    sqlite?.close();
    rmSync(tempRoot, { recursive: true, force: true });
  });

  test("First-time setup closes public registration and supports mobile token refresh rotation & API keys", async () => {
    const beforeSetup = await apiRequest<{ needsSetup: boolean; registrationOpen: boolean }>(
      "/auth/setup-status"
    );
    assert.equal(beforeSetup.status, 200);
    assert.equal(beforeSetup.body.data?.needsSetup, true);
    assert.equal(beforeSetup.body.data?.registrationOpen, true);

    // 1. Register initial admin
    const regAdmin = await apiRequest<{ token: string; user: { id: string; role: string } }>(
      "/auth/register",
      {
        init: {
          method: "POST",
          body: JSON.stringify({
            username: "iso_owner",
            email: "iso_owner@example.com",
            password: "owner_password_123",
          }),
        },
      }
    );
    assert.equal(regAdmin.status, 201);
    assert.equal(regAdmin.body.data?.user.role, UserRole.ADMIN);
    assert.ok(
      regAdmin.headers.get("set-cookie")?.includes("HttpOnly"),
      "Web register should issue HttpOnly refresh cookie"
    );
    ownerToken = regAdmin.body.data!.token;

    // 2. Public registration must now be closed
    const afterSetup = await apiRequest<{ needsSetup: boolean; registrationOpen: boolean }>(
      "/auth/setup-status"
    );
    assert.equal(afterSetup.body.data?.needsSetup, false);
    assert.equal(afterSetup.body.data?.registrationOpen, false);

    const blockedReg = await apiRequest("/auth/register", {
      init: {
        method: "POST",
        body: JSON.stringify({
          username: "intruder",
          email: "intruder@example.com",
          password: "intruder_password_123",
        }),
      },
    });
    assert.equal(blockedReg.status, 403);

    // 3. Mobile login returns JSON refreshToken without HttpOnly cookie, and refresh rotates token
    const mobileLogin = await apiRequest<{ token: string; refreshToken?: string }>("/auth/login", {
      init: {
        method: "POST",
        headers: { "X-Client-Type": "mobile" },
        body: JSON.stringify({
          username: "iso_owner",
          password: "owner_password_123",
        }),
      },
    });
    assert.equal(mobileLogin.status, 200);
    assert.ok(mobileLogin.body.data?.refreshToken, "Mobile login should return JSON refreshToken");
    assert.equal(
      mobileLogin.headers.get("set-cookie"),
      null,
      "Mobile login should not set browser cookie"
    );

    const firstRefresh = mobileLogin.body.data!.refreshToken!;
    const rotated = await apiRequest<{ token: string; refreshToken?: string }>("/auth/refresh", {
      init: {
        method: "POST",
        headers: { "X-Client-Type": "mobile" },
        body: JSON.stringify({ refreshToken: firstRefresh }),
      },
    });
    assert.equal(rotated.status, 200);
    assert.ok(rotated.body.data?.token);
    assert.ok(rotated.body.data?.refreshToken);
    assert.notEqual(
      rotated.body.data?.refreshToken,
      firstRefresh,
      "Refresh must rotate the refresh token"
    );

    // Reusing the rotated-out old token after the concurrency grace window expires
    // must trigger reuse detection (401) and revoke the entire session (even the newer token).
    db.update(userSessions)
      .set({ prevRefreshValidUntil: new Date(Date.now() - 10_000) })
      .run();

    const reusedOld = await apiRequest("/auth/refresh", {
      init: {
        method: "POST",
        headers: { "X-Client-Type": "mobile" },
        body: JSON.stringify({ refreshToken: firstRefresh }),
      },
    });
    assert.equal(reusedOld.status, 401);

    const compromisedNew = await apiRequest("/auth/refresh", {
      init: {
        method: "POST",
        headers: { "X-Client-Type": "mobile" },
        body: JSON.stringify({ refreshToken: rotated.body.data!.refreshToken }),
      },
    });
    assert.equal(
      compromisedNew.status,
      401,
      "Refresh token reuse outside grace window must revoke the active session"
    );

    // Fresh login + explicit logout with refreshToken invalidates that session
    const secondLogin = await apiRequest<{ token: string; refreshToken?: string }>("/auth/login", {
      init: {
        method: "POST",
        headers: { "X-Client-Type": "mobile" },
        body: JSON.stringify({
          username: "iso_owner",
          password: "owner_password_123",
        }),
      },
    });
    assert.equal(secondLogin.status, 200);
    const secondRefresh = secondLogin.body.data!.refreshToken!;

    const logoutRes = await apiRequest("/auth/logout", {
      init: {
        method: "POST",
        headers: { "X-Client-Type": "mobile" },
        body: JSON.stringify({ refreshToken: secondRefresh }),
      },
    });
    assert.equal(logoutRes.status, 200);

    const afterLogoutRefresh = await apiRequest("/auth/refresh", {
      init: {
        method: "POST",
        headers: { "X-Client-Type": "mobile" },
        body: JSON.stringify({ refreshToken: secondRefresh }),
      },
    });
    assert.equal(afterLogoutRefresh.status, 401);

    // 4. API key authentication (header & query param) + revocation
    const createdKey = await apiRequest<{ apiKey: { id: string }; rawKey: string }>("/api-keys", {
      token: ownerToken,
      init: {
        method: "POST",
        body: JSON.stringify({ name: "CI Automation Key" }),
      },
    });
    assert.equal(createdKey.status, 201);
    const rawKey = createdKey.body.data!.rawKey;
    const keyId = createdKey.body.data!.apiKey.id;

    const viaHeader = await apiRequest<{ username: string }>("/auth/me", { apiKey: rawKey });
    assert.equal(viaHeader.status, 200);
    assert.equal(viaHeader.body.data?.username, "iso_owner");

    const viaQuery = await apiRequest<{ username: string }>(
      `/auth/me?api_key=${encodeURIComponent(rawKey)}`
    );
    assert.equal(viaQuery.status, 200);
    assert.equal(viaQuery.body.data?.username, "iso_owner");

    const revoked = await apiRequest(`/api-keys/${keyId}`, {
      token: ownerToken,
      init: { method: "DELETE" },
    });
    assert.equal(revoked.status, 200);

    const afterRevoke = await apiRequest("/auth/me", { apiKey: rawKey });
    assert.equal(afterRevoke.status, 401);
  });

  test("Cross-Space isolation blocks non-members from reading or mutating Space A resources", async () => {
    // Prepare Space A resources (library, photo, album, tag, person)
    const spacesRes = await apiRequest<Array<{ id: string }>>("/spaces", { token: ownerToken });
    assert.equal(spacesRes.status, 200);
    spaceAId = spacesRes.body.data![0]!.id;

    const libRes = await apiRequest<{ id: string }>("/libraries", {
      token: ownerToken,
      spaceId: spaceAId,
      init: {
        method: "POST",
        body: JSON.stringify({ name: "Space A Lib", path: libARoot }),
      },
    });
    assert.equal(libRes.status, 201);
    libAId = libRes.body.data!.id;
    await ScannerService.scanLibrary(libAId);

    const timeline = await apiRequest<{ groups: Array<{ items: Array<{ id: string }> }> }>(
      "/photos/timeline",
      {
        token: ownerToken,
        spaceId: spaceAId,
      }
    );
    assert.equal(timeline.status, 200);
    const timelineItems = timeline.body.data!.groups.flatMap((g) => g.items);
    assert.equal(timelineItems.length, 1);
    mediaAId = timelineItems[0]!.id;

    const albumRes = await apiRequest<{ id: string }>("/albums", {
      token: ownerToken,
      spaceId: spaceAId,
      init: {
        method: "POST",
        body: JSON.stringify({ name: "Secret Album", mediaIds: [mediaAId] }),
      },
    });
    assert.equal(albumRes.status, 201);
    albumAId = albumRes.body.data!.id;

    const tagRes = await apiRequest<{ id: string }>("/tags", {
      token: ownerToken,
      spaceId: spaceAId,
      init: { method: "POST", body: JSON.stringify({ name: "confidential" }) },
    });
    assert.equal(tagRes.status, 201);
    tagAId = tagRes.body.data!.id;

    const personRes = await apiRequest<{ id: string }>("/people", {
      token: ownerToken,
      spaceId: spaceAId,
      init: { method: "POST", body: JSON.stringify({ name: "Alice A" }) },
    });
    assert.equal(personRes.status, 201);
    personAId = personRes.body.data!.id;

    // Create Member (User B) and Outsider (User C)
    const createMember = await apiRequest<{ id: string }>("/users", {
      token: ownerToken,
      init: {
        method: "POST",
        body: JSON.stringify({
          username: "iso_member",
          email: "iso_member@example.com",
          password: "member_password_123",
          role: UserRole.USER,
        }),
      },
    });
    assert.equal(createMember.status, 201);
    memberUserId = createMember.body.data!.id;

    const memberLogin = await apiRequest<{ token: string }>("/auth/login", {
      init: {
        method: "POST",
        body: JSON.stringify({ username: "iso_member", password: "member_password_123" }),
      },
    });
    memberToken = memberLogin.body.data!.token;

    const createOutsider = await apiRequest<{ id: string }>("/users", {
      token: ownerToken,
      init: {
        method: "POST",
        body: JSON.stringify({
          username: "iso_outsider",
          email: "iso_outsider@example.com",
          password: "outsider_password_123",
          role: UserRole.USER,
        }),
      },
    });
    assert.equal(createOutsider.status, 201);

    const outsiderLogin = await apiRequest<{ token: string }>("/auth/login", {
      init: {
        method: "POST",
        body: JSON.stringify({ username: "iso_outsider", password: "outsider_password_123" }),
      },
    });
    outsiderToken = outsiderLogin.body.data!.token;

    const outsiderSpaces = await apiRequest<Array<{ id: string }>>("/spaces", {
      token: outsiderToken,
    });
    spaceCId = outsiderSpaces.body.data![0]!.id;
    assert.notEqual(spaceCId, spaceAId);

    // A) Direct header spoofing (X-Space-Id = spaceA) by outsider must be 403 everywhere
    const spoofedEndpoints = [
      "/photos/timeline",
      "/albums",
      "/tags",
      "/people",
      "/libraries",
      "/explore/highlights",
      `/folders/browse?libraryId=${encodeURIComponent(libAId)}`,
    ];
    for (const ep of spoofedEndpoints) {
      const res = await apiRequest(ep, { token: outsiderToken, spaceId: spaceAId });
      assert.equal(res.status, 403, `Expected 403 for outsider hitting ${ep} with Space A`);
    }

    // B) IDOR check: outsider passes their OWN Space C header but raw Space A resource IDs
    const getPhotoIdor = await apiRequest(`/photos/${mediaAId}`, {
      token: outsiderToken,
      spaceId: spaceCId,
    });
    assert.equal(getPhotoIdor.status, 404);

    const patchPhotoIdor = await apiRequest(`/photos/${mediaAId}`, {
      token: outsiderToken,
      spaceId: spaceCId,
      init: { method: "PATCH", body: JSON.stringify({ title: "Hacked" }) },
    });
    assert.equal(patchPhotoIdor.status, 404);

    const deletePhotoIdor = await apiRequest<{ deletedCount: number }>("/photos/delete", {
      token: outsiderToken,
      spaceId: spaceCId,
      init: { method: "POST", body: JSON.stringify({ ids: [mediaAId] }) },
    });
    assert.equal(deletePhotoIdor.status, 200);
    assert.equal(deletePhotoIdor.body.data?.deletedCount, 0);

    const getAlbumIdor = await apiRequest(`/albums/${albumAId}`, {
      token: outsiderToken,
      spaceId: spaceCId,
    });
    assert.equal(getAlbumIdor.status, 404);

    const patchTagIdor = await apiRequest(`/tags/${tagAId}`, {
      token: outsiderToken,
      spaceId: spaceCId,
      init: { method: "PATCH", body: JSON.stringify({ name: "pwned" }) },
    });
    assert.equal(patchTagIdor.status, 404);

    const getPersonIdor = await apiRequest(`/people/${personAId}`, {
      token: outsiderToken,
      spaceId: spaceCId,
    });
    assert.equal(getPersonIdor.status, 404);

    const deleteFolderIdor = await apiRequest("/folders/entries/delete", {
      token: outsiderToken,
      spaceId: spaceCId,
      init: {
        method: "POST",
        body: JSON.stringify({ libraryId: libAId, folderPaths: ["Private"], mediaIds: [mediaAId] }),
      },
    });
    assert.equal(deleteFolderIdor.status, 404);

    // Verify Space A file & DB record are completely intact
    assert.equal(existsSync(mediaADiskPath), true, "Space A file on disk must remain untouched");
    const verifyPhoto = await apiRequest<{ id: string; title: string | null }>(
      `/photos/${mediaAId}`,
      { token: ownerToken, spaceId: spaceAId }
    );
    assert.equal(verifyPhoto.status, 200);
    assert.equal(verifyPhoto.body.data?.title, null);
  });

  test("Space RBAC strictly enforces VIEWER vs EDITOR vs OWNER capabilities", async () => {
    // Grant User B VIEWER access to Space A
    db.insert(spaceMembers)
      .values({ spaceId: spaceAId, userId: memberUserId, role: SpaceRole.VIEWER })
      .run();

    // VIEWER can read across domains
    assert.equal(
      (await apiRequest("/photos/timeline", { token: memberToken, spaceId: spaceAId })).status,
      200
    );
    assert.equal(
      (await apiRequest("/explore/highlights", { token: memberToken, spaceId: spaceAId })).status,
      200
    );
    assert.equal(
      (
        await apiRequest(`/folders/browse?libraryId=${encodeURIComponent(libAId)}`, {
          token: memberToken,
          spaceId: spaceAId,
        })
      ).status,
      200
    );

    // VIEWER cannot perform EDITOR or OWNER mutations
    assert.equal(
      (
        await apiRequest(`/photos/${mediaAId}`, {
          token: memberToken,
          spaceId: spaceAId,
          init: { method: "PATCH", body: JSON.stringify({ isFavorite: true }) },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiRequest("/tags", {
          token: memberToken,
          spaceId: spaceAId,
          init: { method: "POST", body: JSON.stringify({ name: "viewer-tag" }) },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiRequest("/albums", {
          token: memberToken,
          spaceId: spaceAId,
          init: { method: "POST", body: JSON.stringify({ name: "Viewer Album" }) },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiRequest("/folders/mkdir", {
          token: memberToken,
          spaceId: spaceAId,
          init: { method: "POST", body: JSON.stringify({ libraryId: libAId, name: "Denied" }) },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiRequest("/photos/delete", {
          token: memberToken,
          spaceId: spaceAId,
          init: { method: "POST", body: JSON.stringify({ ids: [mediaAId] }) },
        })
      ).status,
      403
    );

    // Promote User B to EDITOR on Space A
    db.update(spaceMembers)
      .set({ role: SpaceRole.EDITOR })
      .where(and(eq(spaceMembers.spaceId, spaceAId), eq(spaceMembers.userId, memberUserId)))
      .run();

    // EDITOR can edit metadata, create tags, and organize folder entries
    assert.equal(
      (
        await apiRequest(`/photos/${mediaAId}`, {
          token: memberToken,
          spaceId: spaceAId,
          init: { method: "PATCH", body: JSON.stringify({ isFavorite: true }) },
        })
      ).status,
      200
    );
    assert.equal(
      (
        await apiRequest("/tags", {
          token: memberToken,
          spaceId: spaceAId,
          init: { method: "POST", body: JSON.stringify({ name: "editor-tag" }) },
        })
      ).status,
      201
    );
    assert.equal(
      (
        await apiRequest("/folders/entries/metadata", {
          token: memberToken,
          spaceId: spaceAId,
          init: {
            method: "POST",
            body: JSON.stringify({
              libraryId: libAId,
              folderPaths: ["Private"],
              rating: 4,
            }),
          },
        })
      ).status,
      200
    );

    // EDITOR still cannot perform OWNER-only filesystem/library/destructive actions
    assert.equal(
      (
        await apiRequest("/folders/mkdir", {
          token: memberToken,
          spaceId: spaceAId,
          init: { method: "POST", body: JSON.stringify({ libraryId: libAId, name: "NoOwner" }) },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiRequest("/folders/entries/delete", {
          token: memberToken,
          spaceId: spaceAId,
          init: {
            method: "POST",
            body: JSON.stringify({ libraryId: libAId, mediaIds: [mediaAId] }),
          },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiRequest("/photos/delete", {
          token: memberToken,
          spaceId: spaceAId,
          init: { method: "POST", body: JSON.stringify({ ids: [mediaAId] }) },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiRequest("/libraries", {
          token: memberToken,
          spaceId: spaceAId,
          init: { method: "POST", body: JSON.stringify({ name: "Nope", path: libARoot }) },
        })
      ).status,
      403
    );
  });
}
