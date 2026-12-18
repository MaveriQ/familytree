import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { Migrator } from 'kysely/migration';
import { afterAll } from 'vitest';
import { makeDb } from '../../src/db/client';
import { migration0001 } from '../../src/db/migrations/0001_tree';
import { adminUrl, urlFor } from './urls';

const made: string[] = [];

/**
 * A disposable database as it stood at the end of Plan 2: only the first migration, with a little history by two different
 * members. Made with plain SQL, because `withAction` now needs the Plan 3 columns. Dropped when the test file ends.
 */
export async function plan2Db(): Promise<{ name: string; url: string }> {
  const name = `t_${randomBytes(6).toString('hex')}`;
  const admin = new Client({ connectionString: adminUrl() });
  await admin.connect();
  await admin.query(`create database ${name}`);
  await admin.end();
  made.push(name);
  const url = urlFor(name);
  const d = makeDb(url);
  try {
    const m = new Migrator({ db: d, provider: { getMigrations: async () => ({ '0001_tree': migration0001 }) } });
    const { error } = await m.migrateToLatest();
    if (error) throw error;
  } finally { await d.destroy(); }

  const c = new Client({ connectionString: url });
  await c.connect();
  try {
    await c.query('begin');
    const first = (await c.query(`insert into actions (member_id, kind, summary) values ('local-owner', 'import', 'Imported sample.ged') returning id`)).rows[0].id;
    await c.query(`select set_config('familytree.action', $1, true)`, [String(first)]);
    await c.query(`insert into people (id, units) values ('I1', '[{"dialect":"7.0","node":{"tag":"NAME","value":"Sam /Example/","children":[]}}]'), ('I2', '[{"dialect":"7.0","node":{"tag":"NAME","value":"Pat /Example/","children":[]}}]')`);
    await c.query(`insert into families (id, units) values ('F1', '[]')`);
    await c.query(`insert into family_partners (family_id, person_id, position, tag, dialect) values ('F1', 'I1', 0, 'HUSB', '7.0'), ('F1', 'I2', 1, 'WIFE', '7.0')`);
    const second = (await c.query(`insert into actions (member_id, kind, summary) values ('local-editor', 'mark-deceased', 'Marked one person deceased') returning id`)).rows[0].id;
    await c.query(`select set_config('familytree.action', $1, true)`, [String(second)]);
    await c.query(`insert into people (id, units) values ('I3', '[{"dialect":"7.0","node":{"tag":"NAME","value":"Alex /Example/","children":[]}}]')`);
    await c.query(`insert into family_children (family_id, person_id, position, link, dialect) values ('F1', 'I3', 0, 'birth', '7.0')`);
    await c.query('commit');
  } finally { await c.end(); }
  return { name, url };
}

afterAll(async () => {
  if (made.length === 0) return;
  const admin = new Client({ connectionString: adminUrl() });
  await admin.connect();
  for (const n of made.splice(0)) await admin.query(`drop database if exists ${n} with (force)`);
  await admin.end();
});
