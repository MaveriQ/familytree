import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { storedToTree } from '@/gedcom/derive';
import { parseGedcom } from '@/gedcom/parse';
import { toStored } from '@/gedcom/store';
import { accessFor } from '@/server/access';
import { withAction } from '@/server/dal/action';
import { currentMember } from '@/server/dal/member';
import { loadStored, readTreeFor, saveStored } from '@/server/dal/tree';
import { treeFor } from '@/server/redact';
import { EMPTY, editor, freshDb, owner, seeded, viewer } from './helpers';

const load = (f: string) => toStored(parseGedcom(readFileSync(`tests/fixtures/${f}`, 'utf8'))).stored;

test('a tree saved and loaded again is the same', async () => {
  const d = await freshDb();
  const s = load('rich-551.ged');
  await withAction(d, owner, { kind: 'import', summary: 't' }, (tx) => saveStored(tx, EMPTY, s));
  expect(await loadStored(d)).toEqual(s);
});
test('the 7.0 fixture too', async () => {
  const d = await freshDb();
  const s = load('rich-70.ged');
  await withAction(d, owner, { kind: 'import', summary: 't' }, (tx) => saveStored(tx, EMPTY, s));
  expect(await loadStored(d)).toEqual(s);
});
test('saving a small change records only that change', async () => {
  const d = await freshDb();
  const s = load('sample.ged');
  await withAction(d, owner, { kind: 'import', summary: 'a' }, (tx) => saveStored(tx, EMPTY, s));
  const t = structuredClone(s); t.people[0].placeholder = true;
  const id = await withAction(d, owner, { kind: 'import', summary: 'b' }, async (tx, actionId) => { await saveStored(tx, s, t); return actionId; });
  expect(await d.selectFrom('changes').where('action_id', '=', id).select('table_name').execute()).toEqual([{ table_name: 'people' }]);
});
test('removing and re-adding links and people works', async () => {
  const d = await freshDb();
  const s = load('sample.ged');
  await withAction(d, owner, { kind: 'import', summary: 'a' }, (tx) => saveStored(tx, EMPTY, s));
  const t = structuredClone(s);
  t.families[0].children.pop(); t.families.pop();
  await withAction(d, owner, { kind: 'import', summary: 'b' }, (tx) => saveStored(tx, s, t));
  expect(await loadStored(d)).toEqual(t);
});
test('viewers read the redacted tree; editors read everything', async () => {
  const d = await seeded('rich-70.ged');
  const tree = storedToTree(load('rich-70.ged'));
  expect((await readTreeFor(d, viewer))!.data).toEqual(treeFor(accessFor(viewer, tree), tree));
  expect((await readTreeFor(d, editor))!.data.people.find((p) => p.id === 'I2')!.otherNames).not.toEqual([]);
});
test('a member whose role changes is treated by the new role on the next request', async () => {
  const d = await seeded('rich-70.ged');
  await withAction(d, owner, { kind: 'access', summary: 'demote' }, (tx) => tx.updateTable('members').set({ role: 'viewer' }).where('id', '=', 'local-editor').execute());
  process.env.FAMILY_ACT_AS = 'editor';
  try { expect((await currentMember(d)).role).toBe('viewer'); } finally { delete process.env.FAMILY_ACT_AS; }
});
test('an unknown acting role is refused', async () => {
  const d = await freshDb();
  process.env.FAMILY_ACT_AS = 'admin';
  try { await expect(currentMember(d)).rejects.toThrow(/FAMILY_ACT_AS/); } finally { delete process.env.FAMILY_ACT_AS; }
});
test('an empty tree reads as nothing', async () => {
  expect(await readTreeFor(await freshDb(), owner)).toBeNull();
});
