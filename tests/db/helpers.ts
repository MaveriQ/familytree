import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import type { Kysely } from 'kysely';
import { afterAll } from 'vitest';
import { makeDb } from '../../src/db/client';
import type { Database } from '../../src/db/schema';
import { adminUrl, urlFor } from './urls';

const made: { name: string; d: Kysely<Database> }[] = [];
const names = new WeakMap<object, string>();

/** A new, migrated, empty database for one test. Dropped when the test file ends. */
export async function freshDb(): Promise<Kysely<Database>> {
  const name = `t_${randomBytes(6).toString('hex')}`;
  const admin = new Client({ connectionString: adminUrl() });
  await admin.connect();
  await admin.query(`create database ${name} template familytree_test_template`);
  await admin.end();
  const d = makeDb(urlFor(name));
  made.push({ name, d });
  names.set(d, name);
  return d;
}
export const urlOf = (d: Kysely<Database>) => urlFor(names.get(d)!);

afterAll(async () => {
  const admin = new Client({ connectionString: adminUrl() });
  await admin.connect();
  for (const m of made.splice(0)) {
    await m.d.destroy();
    await admin.query(`drop database if exists ${m.name} with (force)`);
  }
  await admin.end();
});
