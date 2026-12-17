import { readFileSync } from 'node:fs';
import { sql } from 'kysely';
import { expect, test } from 'vitest';
import { addMember, freshDb, migratedEmptyDb } from './helpers';

test('migrations create the tables, and the template has the three test members, each with an account', async () => {
  const d = await freshDb();
  expect(await d.selectFrom('members').select(['id', 'status', 'clerk_user_id', 'email']).orderBy('id').execute()).toEqual([
    { id: 'local-editor', status: 'active', clerk_user_id: 'test-editor', email: 'editor@example.com' },
    { id: 'local-owner', status: 'active', clerk_user_id: 'test-owner', email: 'owner@example.com' },
    { id: 'local-viewer', status: 'active', clerk_user_id: 'test-viewer', email: 'viewer@example.com' },
  ]);
  expect((await d.selectFrom('tree_info').select('store_key').execute())[0].store_key).toHaveLength(16);
});
test('the access migration keeps only the local owner, with no account, and removes the two stand-ins', async () => {
  const d = await migratedEmptyDb();
  expect(await d.selectFrom('members').select(['id', 'role', 'status', 'clerk_user_id']).orderBy('id').execute()).toEqual([
    { id: 'local-editor', role: 'editor', status: 'removed', clerk_user_id: null },
    { id: 'local-owner', role: 'owner', status: 'active', clerk_user_id: null },
    { id: 'local-viewer', role: 'viewer', status: 'removed', clerk_user_id: null },
  ]);
});
test('a change to members outside an action is refused, and inside one it is recorded', async () => {
  const d = await freshDb();
  await expect(d.updateTable('members').set({ name: 'X' }).where('id', '=', 'local-viewer').execute()).rejects.toThrow(/every change must belong to an action/);
  const m = await addMember(d, { role: 'editor', email: 'sam@example.com' });
  const ch = await d.selectFrom('changes').selectAll().where('table_name', '=', 'members').execute();
  expect(ch).toHaveLength(1);
  expect(ch[0].row_key).toEqual({ id: m.id });
  expect(ch[0].after).toMatchObject({ email: 'sam@example.com', role: 'editor', status: 'active' });
});
test('one open invitation or membership per address, whatever its capitals', async () => {
  const d = await freshDb();
  await addMember(d, { role: 'viewer', status: 'invited', email: 'sam@example.com' });
  await expect(addMember(d, { role: 'editor', email: 'Sam@Example.com' })).rejects.toThrow(/members_one_open_email/);
  await addMember(d, { role: 'editor', status: 'removed', email: 'SAM@example.com' });   // removed rows don't count
});
test('one active membership per account', async () => {
  const d = await freshDb();
  await addMember(d, { role: 'viewer', userId: 'test-sam' });
  await expect(addMember(d, { role: 'editor', userId: 'test-sam' })).rejects.toThrow(/members_one_account/);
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
