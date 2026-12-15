// One small database interface with two drivers:
//   - DATABASE_URL set     -> Postgres (Neon, Supabase, local Postgres) via `pg`
//   - DATABASE_URL not set -> local PGlite fallback (no cloud account needed)
//
// PGlite is Postgres compiled to WebAssembly. It runs in the same Node process,
// so the SQL and the schema are identical to production. It is for local
// development and tests only: it is not shared between serverless instances.

import { SCHEMA_SQL } from './schema';

export type QueryResult<T> = { rows: T[] };

export interface Database {
  query<T>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}

type GlobalWithDb = typeof globalThis & {
  __leadloopDb?: Promise<Database>;
};

const globalForDb = globalThis as GlobalWithDb;

function isLocalPostgres(url: string): boolean {
  return /(^|@)(localhost|127\.0\.0\.1|\[::1\])(:|$)/i.test(url);
}

async function createPostgresDb(url: string): Promise<Database> {
  const { Pool } = await import('pg');
  const pool = new Pool({
    connectionString: url,
    max: 5,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: true,
    ssl: isLocalPostgres(url) ? undefined : { rejectUnauthorized: false },
  });

  pool.on('error', (error) => {
    console.error('[db] Postgres pool error:', error.message);
  });

  return {
    async query<T>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
      const result = await pool.query(sql, params);
      return { rows: result.rows as T[] };
    },
  };
}

function pgliteDataDir(): string | undefined {
  const configured = process.env.PGLITE_DATA_DIR?.trim();
  if (configured) return configured.toLowerCase() === 'memory' ? undefined : configured;

  // `next dev` keeps local data in .data/pglite. A production server with no
  // DATABASE_URL (for example the e2e run) uses in-memory storage instead.
  return process.env.NODE_ENV === 'development' ? '.data/pglite' : undefined;
}

async function createPgliteDb(): Promise<Database> {
  const { PGlite } = await import('@electric-sql/pglite');
  const dataDir = pgliteDataDir();
  const pglite = dataDir ? new PGlite(dataDir) : new PGlite();

  await pglite.waitReady;
  // Idempotent (CREATE TABLE IF NOT EXISTS), so it is safe on every start.
  await pglite.exec(SCHEMA_SQL);

  return {
    async query<T>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
      const result = await pglite.query<T>(sql, params);
      return { rows: result.rows };
    },
  };
}

async function createDb(): Promise<Database> {
  const url = process.env.DATABASE_URL?.trim();
  return url ? createPostgresDb(url) : createPgliteDb();
}

/** Returns the shared database client, creating it on first use. */
export function getDb(): Promise<Database> {
  if (!globalForDb.__leadloopDb) {
    globalForDb.__leadloopDb = createDb().catch((error) => {
      // Let the next request try again if the first connection failed.
      globalForDb.__leadloopDb = undefined;
      throw error;
    });
  }
  return globalForDb.__leadloopDb;
}
