import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";

const tempRoot = mkdtempSync(join(tmpdir(), "privategl-lib-picker-"));
const dbPath = join(tempRoot, "data", "app.db");
const hostMountsRoot = join(tempRoot, "host_mounts");

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = dbPath;
process.env.REDIS_URL = "redis://127.0.0.1:6399";
process.env.ENABLE_SWAGGER = "false";
process.env.JWT_SECRET = "test_secret_library_picker_1234567890";

const NFD_DIR = "家族写真_\u30CF\u309Aーティ";

describeLibrarySuite();

function describeLibrarySuite(): void {
  let serverUrl = "";
  let stopServer: (() => Promise<void>) | null = null;
  let adminToken = "";
  let adminSpaceId = "";
  let userToken = "";
  let userSpaceId = "";

  let sqlite: typeof import("../src/common/db/index.js").sqlite;
  let getRedisConnection: typeof import("../src/common/queue/index.js").getRedisConnection;
  let closeQueues: (() => Promise<void>) | null = null;

  async function apiJson<T>(
    path: string,
    token: string,
    spaceId: string | undefined,
    init: RequestInit = {}
  ): Promise<{ status: number; body: { success?: boolean; data?: T; message?: string; error?: { code?: string; message?: string } } }> {
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (spaceId) headers.set("X-Space-Id", spaceId);
    if (init.body && typeof init.body === "string" && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const res = await fetch(`${serverUrl}${path}`, { ...init, headers });
    const text = await res.text();
    const parsed = text
      ? (JSON.parse(text) as {
          success?: boolean;
          data?: T;
          message?: string;
          error?: { code?: string; message?: string };
        })
      : {};
    return { status: res.status, body: parsed };
  }

  before(async () => {
    mkdirSync(join(hostMountsRoot, NFD_DIR), { recursive: true });
    mkdirSync(join(hostMountsRoot, "2026_Trips"), { recursive: true });
    mkdirSync(join(hostMountsRoot, ".hidden_sys"), { recursive: true });

    const dbMod = await import("../src/common/db/index.js");
    sqlite = dbMod.sqlite;
    dbMod.runMigrations();

    const { SearchIndexService } = await import("../src/features/photos/service/search-index.service.js");
    SearchIndexService.ensureFtsSchema();

    const queueMod = await import("../src/common/queue/index.js");
    getRedisConnection = queueMod.getRedisConnection;
    queueMod.thumbnailQueue.addBulk = (async () => {
      throw new Error("Redis disabled in standalone test");
    }) as typeof queueMod.thumbnailQueue.addBulk;
    queueMod.thumbnailQueue.add = (async () => {
      throw new Error("Redis disabled in standalone test");
    }) as typeof queueMod.thumbnailQueue.add;
    closeQueues = async () => {
      await Promise.allSettled([queueMod.thumbnailQueue.close(), queueMod.mlQueue.close()]);
    };
    queueMod.getRedisConnection().on("error", () => {});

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

    // 1. Register initial Admin user
    const reg = await apiJson<{ token: string }>("/auth/register", "", undefined, {
      method: "POST",
      body: JSON.stringify({
        username: "server_admin",
        email: "admin@example.com",
        password: "admin_password_123",
      }),
    });
    assert.equal(reg.status, 201);
    adminToken = reg.body.data!.token;

    const adminSpaces = await apiJson<{ id: string }[]>("/spaces", adminToken, undefined);
    assert.equal(adminSpaces.status, 200);
    adminSpaceId = adminSpaces.body.data![0]!.id;

    // 2. Admin creates a regular Non-Admin user & logs in as them
    const createUser = await apiJson<{ id: string }>("/users", adminToken, undefined, {
      method: "POST",
      body: JSON.stringify({
        username: "family_member",
        password: "user_password_123",
        email: "family@example.com",
        role: "user",
      }),
    });
    assert.equal(createUser.status, 201);

    const loginUser = await apiJson<{ token: string }>("/auth/login", "", undefined, {
      method: "POST",
      body: JSON.stringify({
        username: "family_member",
        password: "user_password_123",
      }),
    });
    assert.equal(loginUser.status, 200);
    userToken = loginUser.body.data!.token;

    const userSpaces = await apiJson<{ id: string }[]>("/spaces", userToken, undefined);
    assert.equal(userSpaces.status, 200);
    userSpaceId = userSpaces.body.data![0]!.id;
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

  test("Admin can browse host directories & attach external path; Non-Admin cannot browse/attach host paths and gets managed Space storage", async () => {
    // 1. Admin browses host directory via GET /libraries/browse-fs
    const browseRes = await apiJson<{
      currentPath: string;
      parentPath: string | null;
      breadcrumbs: { name: string; path: string }[];
      shortcuts: { label: string; path: string }[];
      directories: { name: string; path: string }[];
    }>(`/libraries/browse-fs?path=${encodeURIComponent(hostMountsRoot)}`, adminToken, undefined);

    assert.equal(browseRes.status, 200);
    const browseData = browseRes.body.data!;
    assert.equal(browseData.currentPath, resolve(hostMountsRoot));
    assert.ok(browseData.shortcuts.length > 0);
    assert.ok(
      browseData.directories.some((d) => d.name === "2026_Trips"),
      "must include visible folder"
    );
    assert.ok(
      browseData.directories.some((d) => d.name === NFD_DIR),
      "must preserve raw Unicode NFD directory name"
    );
    assert.equal(
      browseData.directories.some((d) => d.name === ".hidden_sys"),
      false,
      "must hide dot-prefixed directories"
    );

    // 2. Admin picks NFD host folder to register external Library
    const pickedNfd = browseData.directories.find((d) => d.name === NFD_DIR)!;
    const adminCreateLib = await apiJson<{ id: string; path: string }>(
      "/libraries",
      adminToken,
      adminSpaceId,
      {
        method: "POST",
        body: JSON.stringify({
          name: "Mounted Party Folder",
          path: pickedNfd.path,
          autoScan: false,
        }),
      }
    );
    assert.equal(adminCreateLib.status, 201);
    assert.equal(adminCreateLib.body.data!.path, pickedNfd.path);

    // 3. Non-Admin is blocked (403) from browsing server filesystem
    const userBrowseRes = await apiJson(
      `/libraries/browse-fs?path=${encodeURIComponent(hostMountsRoot)}`,
      userToken,
      undefined
    );
    assert.equal(userBrowseRes.status, 403);

    // 4. Non-Admin creates a new personal Space and is blocked (403) from attaching an external host path
    const createSpace = await apiJson<{ id: string }>("/spaces", userToken, undefined, {
      method: "POST",
      body: JSON.stringify({ name: "My Private Trips" }),
    });
    assert.equal(createSpace.status, 201);
    const customSpaceId = createSpace.body.data!.id;

    const userExternalAttempt = await apiJson(
      "/libraries",
      userToken,
      customSpaceId,
      {
        method: "POST",
        body: JSON.stringify({
          name: "Attempted Host Leak",
          path: hostMountsRoot,
        }),
      }
    );
    assert.equal(userExternalAttempt.status, 403);

    // 5. Non-Admin creates Managed Library without `path` -> isolated under DATA_DIR/libraries/<spaceId>/<libId>
    const userManagedLib = await apiJson<{ id: string; path: string; name: string }>(
      "/libraries",
      userToken,
      customSpaceId,
      {
        method: "POST",
        body: JSON.stringify({
          name: "Phone Uploads",
          autoScan: true,
        }),
      }
    );
    assert.equal(userManagedLib.status, 201);
    const managedData = userManagedLib.body.data!;
    const expectedManagedPrefix = resolve(join(tempRoot, "data", "libraries", customSpaceId));
    assert.ok(
      managedData.path.startsWith(expectedManagedPrefix),
      `managed library path (${managedData.path}) must live under ${expectedManagedPrefix}`
    );
    assert.ok(existsSync(managedData.path), "managed directory must exist on disk");

    // 6. Non-Admin uploads directly into their Managed Library & browses it cleanly
    const pngBuf = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 60, g: 140, b: 240 } },
    })
      .png()
      .toBuffer();

    const uploadRes = await fetch(
      `${serverUrl}/folders/upload?libraryId=${encodeURIComponent(managedData.id)}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${userToken}`,
          "X-Space-Id": customSpaceId,
          "X-File-Name": encodeURIComponent("selfie.png"),
          "Content-Type": "application/octet-stream",
        },
        body: new Uint8Array(pngBuf),
      }
    );
    assert.equal(uploadRes.status, 201);

    const browseManaged = await apiJson<{ media: { filename: string }[] }>(
      `/folders/browse?libraryId=${encodeURIComponent(managedData.id)}`,
      userToken,
      customSpaceId
    );
    assert.equal(browseManaged.status, 200);
    assert.equal(browseManaged.body.data!.media.length, 1);
    assert.equal(browseManaged.body.data!.media[0]!.filename, "selfie.png");
    assert.ok(userSpaceId.length > 0);
  });
}
