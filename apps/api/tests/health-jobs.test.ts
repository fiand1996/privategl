import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import {
  SystemQueueAction,
  SystemQueueId,
  UserRole,
  type SystemJobsOverview,
} from "@repo/contracts";

const tempRoot = mkdtempSync(join(tmpdir(), "privategl-health-jobs-"));
const dbPath = join(tempRoot, "data", "app.db");

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = dbPath;
process.env.REDIS_URL = "redis://127.0.0.1:6399";
process.env.ENABLE_SWAGGER = "false";
process.env.JWT_SECRET = "test_secret_health_jobs_1234567890";

describeHealthJobsSuite();

function describeHealthJobsSuite(): void {
  let serverUrl = "";
  let stopServer: (() => Promise<void>) | null = null;
  let adminToken = "";
  let userToken = "";

  let sqlite: typeof import("../src/common/db/index.js").sqlite;
  let getRedisConnection: typeof import("../src/common/queue/index.js").getRedisConnection;
  let closeQueues: (() => Promise<void>) | null = null;

  async function apiJson<T>(
    path: string,
    token: string,
    init: RequestInit = {},
  ): Promise<{
    status: number;
    body: {
      success?: boolean;
      data?: T;
      error?: { code?: string; message?: string };
    };
  }> {
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (init.body && typeof init.body === "string" && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const res = await fetch(`${serverUrl}${path}`, { ...init, headers });
    const text = await res.text();
    const parsed = text
      ? (JSON.parse(text) as {
          success?: boolean;
          data?: T;
          error?: { code?: string; message?: string };
        })
      : {};
    return { status: res.status, body: parsed };
  }

  before(async () => {
    mkdirSync(join(tempRoot, "data"), { recursive: true });

    const dbMod = await import("../src/common/db/index.js");
    sqlite = dbMod.sqlite;
    dbMod.runMigrations();

    const queueMod = await import("../src/common/queue/index.js");
    getRedisConnection = queueMod.getRedisConnection;
    getRedisConnection().on("error", () => {});
    closeQueues = async () => {
      await Promise.allSettled([
        queueMod.thumbnailQueue.close(),
        queueMod.mlQueue.close(),
      ]);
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

    const reg = await apiJson<{ token: string }>("/auth/register", "", {
      method: "POST",
      body: JSON.stringify({
        username: "jobs_admin",
        email: "jobs_admin@example.com",
        password: "admin_password_123",
      }),
    });
    assert.equal(reg.status, 201);
    adminToken = reg.body.data!.token;

    const created = await apiJson<{ id: string }>("/users", adminToken, {
      method: "POST",
      body: JSON.stringify({
        username: "jobs_viewer",
        email: "jobs_viewer@example.com",
        password: "viewer_password_123",
        role: UserRole.USER,
      }),
    });
    assert.equal(created.status, 201);

    const login = await apiJson<{ token: string }>("/auth/login", "", {
      method: "POST",
      body: JSON.stringify({
        username: "jobs_viewer",
        password: "viewer_password_123",
      }),
    });
    assert.equal(login.status, 200);
    userToken = login.body.data!.token;
  });

  after(async () => {
    if (stopServer) await stopServer();
    if (closeQueues) await closeQueues();
    try {
      getRedisConnection?.().disconnect();
    } catch {
      // ignore disconnect error in offline test
    }
    sqlite?.close();
    rmSync(tempRoot, { recursive: true, force: true });
  });

  test("enforces admin role on job monitoring routes", async () => {
    const getRes = await apiJson<SystemJobsOverview>("/health/jobs", userToken);
    assert.equal(getRes.status, 403);

    const postRes = await apiJson(
      `/health/jobs/${SystemQueueId.THUMBNAIL}/${SystemQueueAction.PAUSE}`,
      userToken,
      { method: "POST" },
    );
    assert.equal(postRes.status, 403);
  });

  test("degrades gracefully when Redis is offline and reports maintenance settings", async () => {
    const res = await apiJson<SystemJobsOverview>("/health/jobs", adminToken);
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);

    const overview = res.body.data!;
    assert.equal(overview.queues.length, 2);

    const queueIds = overview.queues.map((q) => q.id).sort();
    assert.deepEqual(queueIds, [SystemQueueId.ML, SystemQueueId.THUMBNAIL]);

    for (const queue of overview.queues) {
      assert.equal(queue.redisAvailable, false);
      assert.equal(queue.paused, false);
      assert.deepEqual(queue.counts, {
        active: 0,
        waiting: 0,
        delayed: 0,
        failed: 0,
      });
      assert.deepEqual(queue.recentFailed, []);
    }

    assert.deepEqual(overview.activeScans, []);
    assert.equal(typeof overview.maintenance.autoScanIntervalMinutes, "number");
    assert.equal(typeof overview.maintenance.enableFileWatcher, "boolean");
    assert.equal(overview.maintenance.watchedLibrariesCount, 0);
    assert.equal(typeof overview.maintenance.trashRetentionDays, "number");
    assert.equal(typeof overview.maintenance.resumeInterruptedScansOnBoot, "boolean");
    assert.ok(overview.checkedAt);
  });

  test("validates queue action params and returns 503 when Redis is offline", async () => {
    const invalidRes = await apiJson(
      `/health/jobs/invalid_queue/${SystemQueueAction.PAUSE}`,
      adminToken,
      { method: "POST" },
    );
    assert.equal(invalidRes.status, 422);

    const offlineActionRes = await apiJson(
      `/health/jobs/${SystemQueueId.THUMBNAIL}/${SystemQueueAction.PAUSE}`,
      adminToken,
      { method: "POST" },
    );
    assert.equal(offlineActionRes.status, 503);
    assert.equal(offlineActionRes.body.error?.code, "SERVICE_UNAVAILABLE");
  });
}
