import { readFileSync } from 'node:fs';
import { sql } from 'kysely';
import { expect, test } from 'vitest';
import { freshDb } from './helpers';

test('migrations create the tables and the three local members', async () => {
  const d = await freshDb();
  expect(await d.selectFrom('members').select(['id', 'role']).orderBy('id').execute()).toEqual([
    { id: 'local-editor', role: 'editor' }, { id: 'local-owner', role: 'owner' }, { id: 'local-viewer', role: 'viewer' }]);
  expect((await d.selectFrom('tree_info').select('store_key').execute())[0].store_key).toHaveLength(16);
});
test('a tree change with no action is refused by the database', async () => {
  const d = await freshDb();
  await expect(d.insertInto('people').values({ id: 'I1', placeholder: false, units: JSON.stringify([]), deleted_at: null }).execute())
    .rejects.toThrow('every change must belong to an action');
});
test('a change inside an action is recorded with before and after', async () => {
  const d = await freshDb();
  await d.transaction().execute(async (trx) => {
    const { id } = await trx.insertInto('actions').values({ member_id: 'local-owner', kind: 'test', summary: 't', import_id: null }).returning('id').executeTakeFirstOrThrow();
    await sql`select set_config('familytree.action', ${String(id)}, true)`.execute(trx);
    await trx.insertInto('people').values({ id: 'I1', placeholder: false, units: JSON.stringify([]), deleted_at: null }).execute();
    await trx.updateTable('people').set({ placeholder: true }).where('id', '=', 'I1').execute();
    await trx.updateTable('people').set({ placeholder: true }).where('id', '=', 'I1').execute(); // no real change
  });
  const ch = await d.selectFrom('changes').selectAll().orderBy('id').execute();
  expect(ch.map((c) => [c.table_name, c.before?.placeholder ?? null, c.after?.placeholder ?? null])).toEqual(
    [['people', null, false], ['people', false, true]]);
});
test('the database is only reachable from this computer', () => {
  expect(readFileSync('compose.yaml', 'utf8')).toMatch(/['"]?127\.0\.0\.1:5433:5432['"]?/);
});
