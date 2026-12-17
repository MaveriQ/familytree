import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { Database } from './schema';

// bigint columns (action ids) come back as numbers; they never get near 2^53.
pg.types.setTypeParser(20, (v) => Number(v));

export function makeDb(url: string): Kysely<Database> {
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: url, max: 10 }) }) });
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
