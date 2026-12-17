import { Client } from 'pg';
import { sql } from 'kysely';
import { expect, test } from 'vitest';
import globalSetup from '../e2e/global-setup';
import { assertE2eConnection, assertE2eUrl } from '../e2e/target';
import { adminUrl } from './urls';
import { memberRow, migratedEmptyDb, urlOf } from './helpers';

// Other test files make and drop t_ databases at the same time, so those are left out.
const databases = async () => {
  const c = new Client({ connectionString: adminUrl() });
  await c.connect();
  try { return (await c.query('select datname from pg_database order by 1')).rows.map((r) => r.datname as string).filter((n) => !/^t_[0-9a-f]{12}$/.test(n));  } finally { await c.end(); }
};
const refusal = /Refusing to use ".*": the browser tests may only use familytree_e2e\./;

test('a wrong target is refused before anything is created or changed', async () => {
  const d = await migratedEmptyDb();
  await sql`create table sentinel (n int)`.execute(d);
  await sql`insert into sentinel values (7)`.execute(d);
  const ledger = await sql`select name from kysely_migration order by name`.execute(d);
  const owner = await memberRow(d, 'local-owner');
  const dbsBefore = await databases();
  const saved = process.env.E2E_DATABASE_URL;
  process.env.E2E_DATABASE_URL = urlOf(d);
  try { await expect(globalSetup()).rejects.toThrow(refusal); } finally { if (saved) process.env.E2E_DATABASE_URL = saved; else delete process.env.E2E_DATABASE_URL; }
  expect((await sql`select name from kysely_migration order by name`.execute(d)).rows).toEqual(ledger.rows);
  expect(await memberRow(d, 'local-owner')).toEqual(owner);
  expect((await sql<{ n: number }>`select n from sentinel`.execute(d)).rows).toEqual([{ n: 7 }]);
  expect(await databases()).toEqual(dbsBefore);
});
test('a URL that merely contains the name, or carries options, is refused', () => {
  for (const u of ['postgres://x:y@127.0.0.1:5433/familytree_e2e_x', 'postgres://x:y@127.0.0.1:5433/x_familytree_e2e',
    'postgres://x:y@127.0.0.1:5433/familytree', 'postgres://x:y@127.0.0.1:5433/familytree_e2e?options=-c%20x%3D1', 'postgres://x:y@127.0.0.1:5433/'])
    expect(() => assertE2eUrl(u)).toThrow(refusal);
});
test('an absent test database is accepted without connecting', () => {
  expect(() => assertE2eUrl('postgres://familytree:familytree@127.0.0.1:1/familytree_e2e')).not.toThrow();   // port 1: a connection would fail
});
test('the connection check refuses any database but familytree_e2e', async () => {
  const d = await migratedEmptyDb();
  await expect(assertE2eConnection(d)).rejects.toThrow(refusal);
});
