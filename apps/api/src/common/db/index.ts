import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema.js";
import { CONFIG } from "../config/index.js";
import { createScopedLogger } from "../logger/index.js";

const log = createScopedLogger("Database");

const databasePath = CONFIG.DATABASE_URL;
export const resolvedDatabasePath =
  databasePath === ":memory:" ? databasePath : resolve(databasePath);

if (resolvedDatabasePath !== ":memory:") {
  mkdirSync(dirname(resolvedDatabasePath), { recursive: true });
}

export const sqlite = new Database(resolvedDatabasePath, {
  timeout: 10000,
});

sqlite.pragma("journal_mode = WAL");
sqlite.pragma("synchronous = NORMAL");
sqlite.pragma("foreign_keys = ON");
sqlite.pragma("cache_size = -64000");
sqlite.pragma("temp_store = MEMORY");
sqlite.pragma("mmap_size = 268435456");

export const db = drizzle(sqlite, { schema });

export function getMigrationsFolder(): string {
  const candidates = [
    resolve(process.cwd(), "drizzle"),
    resolve(process.cwd(), "apps/api/drizzle"),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return resolve(process.cwd(), "drizzle");
}

export function runMigrations(): void {
  const migrationsFolder = getMigrationsFolder();
  if (!existsSync(migrationsFolder)) {
    log.warn(
      { migrationsFolder },
      "Migrations folder not found, skipping auto-migration"
    );
    return;
  }

  try {
    log.info({ migrationsFolder }, "Auto-applying migrations...");
    migrate(db, { migrationsFolder });
    // Ensure SQLite query planner statistics exist across all tables/indexes
    try {
      sqlite.pragma("optimize=0x10002");
    } catch {
      sqlite.pragma("optimize");
    }
    log.info("Database migrations applied successfully");
  } catch (err: unknown) {
    log.error({ err }, "Database migration error");
    throw err;
  }
}

export { schema };
