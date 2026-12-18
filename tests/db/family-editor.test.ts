import { expect, test } from 'vitest';
import { writeGedcom } from '@/gedcom/write';
import { parseGedcom } from '@/gedcom/parse';
import { toStored } from '@/gedcom/store';
import { latestActionId } from '@/server/dal/action';
import { addRelative } from '@/server/dal/editor';
import { changeParentLink } from '@/server/dal/family';
import { loadStored } from '@/server/dal/tree';
import { undoLatest } from '@/server/dal/undo';
import { migratedEmptyDb, owner } from './helpers';

const actor = { ...owner, revision: 0 };

test('step-parent adoption retains the birth family and survives both GEDCOM exports', async () => {
  const db = await migratedEmptyDb();
  const parent = await addRelative(db, actor, { name: 'Parent Example' }, 0);
  const version = () => latestActionId(db);
  const child = await addRelative(db, actor, { anchor: parent, relation: 'child', name: 'Child Example', parentLink: 'birth' }, await version());
  const birth = (await loadStored(db)).families.find((family) => family.children.some((link) => link.personId === child))!;
  await addRelative(db, actor, { anchor: parent, relation: 'spouse', name: 'Partner Example', marriage: 'not-married' }, await version());
  const couple = (await loadStored(db)).families.find((family) => family.partners.length === 2)!;
  expect(couple.units[0].node).toMatchObject({ tag: 'NO', value: 'MARR' });
  await addRelative(db, actor, { anchor: parent, relation: 'child', family: couple.id, existing: child, parentLink: 'adopted' }, await version());
  await expect(changeParentLink(db, actor, couple.id, child, 'birth', await version())).rejects.toThrow('already has a recorded birth family');

  for (const dialect of ['5.5.1', '7.0'] as const) {
    const roundTrip = toStored(parseGedcom(writeGedcom(await loadStored(db), dialect).text)).stored;
    expect(roundTrip.families.find((family) => family.id === birth.id)?.children[0].link).toBe('birth');
    expect(roundTrip.families.find((family) => family.id === couple.id)?.children[0].link).toBe('adopted');
  }
  await changeParentLink(db, actor, couple.id, child, 'foster', await version());
  expect((await loadStored(db)).families.find((family) => family.id === couple.id)?.children[0].link).toBe('foster');
  await undoLatest(db, actor, await version());
  expect((await loadStored(db)).families.find((family) => family.id === couple.id)?.children[0].link).toBe('adopted');
});

test('other parent unknown keeps a child out of the known couple family', async () => {
  const db = await migratedEmptyDb();
  const parent = await addRelative(db, actor, { name: 'Parent Example' }, 0);
  await addRelative(db, actor, { anchor: parent, relation: 'spouse', name: 'Spouse Example' }, await latestActionId(db));
  const child = await addRelative(db, actor, { anchor: parent, relation: 'child', name: 'Child Example', otherParentUnknown: true }, await latestActionId(db));
  const tree = await loadStored(db);
  expect(tree.families.find((family) => family.children.some((link) => link.personId === child))
    ?.partners.map((partner) => partner.personId)).toEqual([parent]);
  expect(tree.families.find((family) => family.partners.length === 2)?.children).toEqual([]);
});
