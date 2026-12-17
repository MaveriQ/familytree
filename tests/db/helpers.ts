import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import type { Kysely } from 'kysely';
import { readFileSync } from 'node:fs';
import { afterAll } from 'vitest';
import { parseGedcom } from '../../src/gedcom/parse';
import { toStored } from '../../src/gedcom/store';
import { emptyStored } from '../../src/gedcom/node';
import type { Member } from '../../src/server/access';
import { withAction } from '../../src/server/dal/action';
import { saveStored } from '../../src/server/dal/tree';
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

export const owner: Member = { id: 'local-owner', name: 'Local owner', role: 'owner' };
export const editor: Member = { id: 'local-editor', name: 'Local editor', role: 'editor' };
export const viewer: Member = { id: 'local-viewer', name: 'Local viewer', role: 'viewer' };
export const EMPTY = emptyStored();

/** A fresh database holding this GEDCOM text, saved in one import action with the file's own ids. */
export async function seededText(text: string): Promise<Kysely<Database>> {
  const d = await freshDb();
  const { stored } = toStored(parseGedcom(text));
  await withAction(d, owner, { kind: 'import', summary: 'seed' }, (tx) => saveStored(tx, EMPTY, stored));
  return d;
}
export const seeded = (file: string) => seededText(readFileSync(`tests/fixtures/${file}`, 'utf8'));

/** One small action that changes one row, for tests about a tree that changed under a reviewer. */
export async function touchTree(d: Kysely<Database>, member: Member): Promise<void> {
  await withAction(d, member, { kind: 'import', summary: 'touch' }, async (tx) => {
    const p = await tx.selectFrom('people').select('id').orderBy('seq').limit(1).executeTakeFirstOrThrow();
    await tx.updateTable('people').set({ placeholder: true }).where('id', '=', p.id).execute();
  });
}
