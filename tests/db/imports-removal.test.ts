import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { withAction } from '@/server/dal/action';
import { cancelImport, uploadImport } from '@/server/dal/imports';
import { Forbidden } from '@/server/errors';
import { addMember, owner, seeded } from './helpers';

const file = readFileSync('tests/fixtures/second.ged');
const change = (d: Awaited<ReturnType<typeof seeded>>, id: string, set: { status?: 'removed'; role?: 'viewer' }) =>
  withAction(d, owner, { kind: 'access', summary: 't' }, async (tx) => { await tx.updateTable('members').set(set).where('id', '=', id).execute(); });

test.each([[{ status: 'removed' as const }], [{ role: 'viewer' as const }]])('an upload under way when the editor is %o stores nothing', async (set) => {
  const d = await seeded('sample.ged');
  const sam = await addMember(d, { role: 'editor' });
  await expect(uploadImport(d, sam, 'x.ged', file, () => change(d, sam.id, set))).rejects.toBeInstanceOf(Forbidden);
  expect(await d.selectFrom('imports').select('id').execute()).toEqual([]);
});
test('a cancellation under way when the editor is removed deletes nothing', async () => {
  const d = await seeded('sample.ged');
  const sam = await addMember(d, { role: 'editor' });
  const id = await uploadImport(d, sam, 'x.ged', file);
  await expect(cancelImport(d, sam, id, () => change(d, sam.id, { status: 'removed' }))).rejects.toBeInstanceOf(Forbidden);
  expect((await d.selectFrom('imports').select('status').where('id', '=', id).executeTakeFirstOrThrow()).status).toBe('pending');
});
test('an active editor can still upload and cancel their own pending file, with no history entry', async () => {
  const d = await seeded('sample.ged');
  const sam = await addMember(d, { role: 'editor' });
  const before = (await d.selectFrom('actions').select('id').execute()).length;
  const id = await uploadImport(d, sam, 'x.ged', file);
  await cancelImport(d, sam, id);
  expect(await d.selectFrom('imports').select('id').execute()).toEqual([]);
  expect((await d.selectFrom('actions').select('id').execute()).length).toBe(before);
});
