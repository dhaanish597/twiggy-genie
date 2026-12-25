import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.js";

const { Pool } = pg;

export type Database = NodePgDatabase<typeof schema>;

let cachedPool: pg.Pool | null = null;
let cachedDb: Database | null = null;

export function createDatabase(connectionString?: string): { db: Database; pool: pg.Pool } {
  const url =
    connectionString ??
    process.env.DATABASE_URL ??
    "postgresql://dhaanish@localhost:5432/twiggy_genie_dev";

  const pool = new Pool({
    connectionString: url,
    max: 15,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  const db = drizzle(pool, { schema });
  return { db, pool };
}

export function getDb(): Database {
  if (!cachedDb) {
    const created = createDatabase();
    cachedPool = created.pool;
    cachedDb = created.db;
  }
  return cachedDb;
}

export function getPool(): pg.Pool {
  if (!cachedPool) {
    const created = createDatabase();
    cachedPool = created.pool;
    cachedDb = created.db;
  }
  return cachedPool;
}

export async function closeDb(): Promise<void> {
  if (cachedPool) {
    await cachedPool.end();
    cachedPool = null;
    cachedDb = null;
  }
}

export * from "./schema.js";
