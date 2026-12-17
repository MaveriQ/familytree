import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from 'pg';
import { sql } from 'kysely';
import { expect, test } from 'vitest';
import { compareSource, takeSnapshot, verifyMarker } from '../../scripts/rehearsal-snapshot';
import { freshDb, urlOf } from './helpers';
import { adminUrl, urlFor } from './urls';
import { plan2Db } from './plan2-db';

const run = (env: Record<string, string>) => spawnSync('bash', ['scripts/rehearse-upgrade.sh'], { env: { ...process.env, ...env }, encoding: 'utf8', timeout: 150_000 });
const databases = async () => {
  const c = new Client({ connectionString: adminUrl() });
  await c.connect();
  try { return (await c.query(`select datname from pg_database where datname like 'rehearsal\\_%'`)).rows.map((r) => r.datname as string); } finally { await c.end(); }
};

test('a name that already exists stops the script before anything is touched, and the existing database survives', async () => {
  const taken = await freshDb();
  const name = new URL(urlOf(taken)).pathname.slice(1);
  await taken.schema.createTable('sentinel').addColumn('v', 'text').execute();
  await taken.insertInto('sentinel' as never).values({ v: 'still here' } as never).execute();
  const src = await freshDb();
  const r = run({ SOURCE_DB: new URL(urlOf(src)).pathname.slice(1), REHEARSAL_DB_NAME: name });
  expect(r.status).not.toBe(0);
  expect(r.stderr).toContain('already exists');
  expect((await taken.selectFrom('sentinel' as never).selectAll().execute())).toEqual([{ v: 'still here' }]);
});
test('a source that does not exist stops the script, and no copy is left behind', async () => {
  const before = await databases();
  const r = run({ SOURCE_DB: 'no_such_database_here' });
  expect(r.status).not.toBe(0);
  expect(r.stderr).toContain('There is no database named');
  expect(await databases()).toEqual(before);
});
test('an unreachable server stops the script before anything is created', async () => {
  const src = await freshDb();
  const r = run({ SOURCE_DB: new URL(urlOf(src)).pathname.slice(1), REHEARSAL_BASE_URL: 'postgres://familytree:familytree@127.0.0.1:1' });
  expect(r.status).not.toBe(0);
});
test('the marker proves an address leads to the database made for this run, and nothing else', async () => {
  const a = await freshDb(), b = await freshDb();
  await sql`create table rehearsal_marker (run text not null)`.execute(a);
  await sql`insert into rehearsal_marker values ('run-1')`.execute(a);
  expect(await verifyMarker(urlOf(a), 'run-1')).toBe(true);
  expect(await verifyMarker(urlOf(a), 'run-2')).toBe(false);   // another run's marker
  expect(await verifyMarker(urlOf(b), 'run-1')).toBe(false);   // a different database with no marker
  expect(await verifyMarker('postgres://familytree:familytree@127.0.0.1:1/x', 'run-1')).toBe(false);
});
test('if the copy cannot be deleted, the script says so and fails, even though every check passed', async () => {
  const src = await plan2Db();
  const real = spawnSync('which', ['psql'], { encoding: 'utf8' }).stdout.trim();
  const shim = mkdtempSync(path.join(tmpdir(), 'shim-'));
  writeFileSync(path.join(shim, 'psql'), `#!/usr/bin/env bash\ncase "$*" in *"drop database"*) echo "permission denied" >&2; exit 1;; esac\nexec ${real} "$@"\n`);
  chmodSync(path.join(shim, 'psql'), 0o755);
  const name = `rehearsal_leftover_${Date.now()}`;
  const r = run({ SOURCE_DB: src.name, REHEARSAL_DB_NAME: name, PATH: `${shim}:${process.env.PATH}` });
  expect(r.status).not.toBe(0);
  expect(r.stderr).toContain(`could not delete the copy "${name}"`);
  expect(await databases()).toContain(name);                  // it is really still there, as the message says
  const c = new Client({ connectionString: adminUrl() });      // tidy up after the test
  await c.connect(); await c.query(`drop database if exists ${name} with (force)`); await c.end();
}, 180_000);
test('a bad name is refused outright', () => {
  expect(run({ REHEARSAL_DB_NAME: 'x; drop database familytree' }).status).not.toBe(0);
});
test('the happy path: counts are printed, nothing is left behind, and the source is unchanged', async () => {
  const src = await plan2Db();
  const before = await takeSnapshot(src.url);
  const left = await databases();
  const r = run({ SOURCE_DB: src.name });
  expect(r.stderr).toBe('');
  expect(r.status).toBe(0);
  expect(r.stdout).toContain('Rehearsal passed');
  expect(r.stdout).toMatch(/people 3/);
  expect(await databases()).toEqual(left);
  expect(compareSource(before, await takeSnapshot(src.url))).toEqual([]);
  expect(urlFor(src.name)).toBe(src.url);
}, 180_000);
