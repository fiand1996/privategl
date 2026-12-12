import { parentPort, workerData } from "node:worker_threads";
import Database from "better-sqlite3";
import {
  computeRollupDomainsOnDb,
  type ExploreRollupDomain,
} from "../helper/explore-rollup.compute.js";

interface RollupWorkerRequest {
  id: number;
  spaceId: string;
  domains: ExploreRollupDomain[];
}

const dbPath = (workerData as { dbPath: string }).dbPath;
const readDb = new Database(dbPath, {
  readonly: true,
  fileMustExist: true,
  timeout: 10000,
});
readDb.pragma("busy_timeout = 5000");
readDb.pragma("temp_store = MEMORY");

if (parentPort) {
  parentPort.on("message", (msg: RollupWorkerRequest) => {
    try {
      const result = computeRollupDomainsOnDb(readDb, msg.spaceId, msg.domains);
      parentPort!.postMessage({ id: msg.id, ok: true, result });
    } catch (err: unknown) {
      parentPort!.postMessage({
        id: msg.id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  parentPort.on("close", () => {
    try {
      readDb.close();
    } catch {
      // ignore close errors during shutdown
    }
  });
}

process.on("exit", () => {
  try {
    if (readDb.open) readDb.close();
  } catch {
    // ignore
  }
});
