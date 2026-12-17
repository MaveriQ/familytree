import { sql, type Kysely } from 'kysely';
import type { Database } from '../../src/db/schema';
import { E2E_DB } from './reset';

const refuse = (name: string) => new Error(`Refusing to use "${name}": the browser tests may only use ${E2E_DB}.`);

/** Looks only at the URL, never connects, so it can run before the database has been created. */
export function assertE2eUrl(url: string): void {
  let u: URL;
  try { u = new URL(url); } catch { throw refuse(url.replace(/\/\/[^@/]*@/, '//')); }
  const name = decodeURIComponent(u.pathname.replace(/^\//, ''));
  if (name !== E2E_DB || u.search !== '') throw refuse(name || '(none)');
}

/** The connection really is to the browser-test database. Run before migrating. */
export async function assertE2eConnection(d: Kysely<Database>): Promise<void> {
  const { rows } = await sql<{ name: string }>`select current_database() as name`.execute(d);
  if (rows[0].name !== E2E_DB) throw refuse(rows[0].name);
}
