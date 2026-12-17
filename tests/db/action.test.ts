import { expect, test } from 'vitest';
import { latestActionId, StaleError, withAction } from '../../src/server/dal/action';
import { freshDb } from './helpers';
import { dump, reverseAction } from './reverse';

const owner = { id: 'local-owner', role: 'owner' as const };
const person = (id: string) => ({ id, placeholder: false, units: '[]', deleted_at: null });

test('an action that fails leaves nothing behind', async () => {
  const d = await freshDb();
  await expect(withAction(d, owner, { kind: 'import', summary: 'x' }, async (tx) => {
    await tx.insertInto('people').values(person('I1')).execute();
    throw new Error('stop');
  })).rejects.toThrow('stop');
  expect(await d.selectFrom('people').selectAll().execute()).toEqual([]);
  expect(await d.selectFrom('actions').selectAll().execute()).toEqual([]);
});
test('an action with no changes is not recorded', async () => {
  const d = await freshDb();
  await withAction(d, owner, { kind: 'import', summary: 'x' }, async () => {});
  expect(await latestActionId(d)).toBe(0);
});
test('an out-of-date caller is refused before any action exists', async () => {
  const d = await freshDb();
  await withAction(d, owner, { kind: 'import', summary: 'a' }, async (tx) => { await tx.insertInto('people').values(person('I1')).execute(); });
  const seen = await latestActionId(d);
  await withAction(d, owner, { kind: 'import', summary: 'b' }, async (tx) => { await tx.insertInto('people').values(person('I2')).execute(); });
  await expect(withAction(d, owner, { kind: 'import', summary: 'c' }, async (tx) => { await tx.insertInto('people').values(person('I3')).execute(); }, { basedOn: seen }))
    .rejects.toBeInstanceOf(StaleError);
  expect((await d.selectFrom('actions').selectAll().execute()).length).toBe(2);
});
test('a caller that saw the latest action is not refused by its own action', async () => {
  const d = await freshDb();
  await withAction(d, owner, { kind: 'import', summary: 'a' }, async (tx) => { await tx.insertInto('people').values(person('I1')).execute(); });
  await withAction(d, owner, { kind: 'import', summary: 'b' }, async (tx) => { await tx.insertInto('people').values(person('I2')).execute(); }, { basedOn: await latestActionId(d) });
  expect(await d.selectFrom('people').select('id').execute()).toHaveLength(2);
});
test('two writers that saw the same tree: one commits, the other is refused, and nothing is doubled', async () => {
  const d = await freshDb();
  const seen = await latestActionId(d);
  const go = (id: string) => withAction(d, owner, { kind: 'import', summary: id }, async (tx) => {
    await new Promise((r) => setTimeout(r, 100)); // overlap on purpose
    await tx.insertInto('people').values(person(id)).execute();
  }, { basedOn: seen });
  const results = await Promise.allSettled([go('I1'), go('I2')]);
  expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason).toBeInstanceOf(StaleError);
  expect(await d.selectFrom('people').select('id').execute()).toHaveLength(1);
  expect(await d.selectFrom('actions').select('id').execute()).toHaveLength(1);
});
test('history holds enough to reverse an action exactly', async () => {
  const d = await freshDb();
  await withAction(d, owner, { kind: 'import', summary: 'a' }, async (tx) => { await tx.insertInto('people').values(person('I1')).execute(); });
  const before = await dump(d);
  const id = await withAction(d, owner, { kind: 'import', summary: 'b' }, async (tx, actionId) => {
    await tx.insertInto('people').values(person('I2')).execute();
    await tx.updateTable('people').set({ placeholder: true }).where('id', '=', 'I1').execute();
    await tx.deleteFrom('people').where('id', '=', 'I2').execute();
    await tx.insertInto('people').values(person('I3')).execute();
    return actionId;
  });
  await reverseAction(d, id);
  expect(await dump(d)).toEqual(before);
});
