import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { Database } from './schema';

// bigint columns (action ids) come back as numbers; they never get near 2^53.
pg.types.setTypeParser(20, (v) => Number(v));

export function makeDb(url: string): Kysely<Database> {
  const pool = new pg.Pool({ connectionString: url, max: Number(process.env.DB_POOL_MAX) || 10, idleTimeoutMillis: Number(process.env.DB_POOL_IDLE) || 10_000 });
  // An idle connection the server closes (a restart, or a database dropped under it) must not crash the process.
  pool.on('error', (e) => { if ((e as { code?: string }).code !== '57P01') console.error('database connection error:', e.message); });
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}

const g = globalThis as unknown as { __familytreeDb?: Kysely<Database> };

/** One pool per process, from DATABASE_URL. */
export function db(): Kysely<Database> {
  if (!g.__familytreeDb) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set. Copy .env.example to .env.local.');
    g.__familytreeDb = makeDb(url);
  }
  return g.__familytreeDb;
}

/** Closes the shared pool, so the next db() reads DATABASE_URL again. */
export async function closeDb(): Promise<void> {
  const d = g.__familytreeDb;
  g.__familytreeDb = undefined;
  await d?.destroy();
}
