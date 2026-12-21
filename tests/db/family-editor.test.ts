import { expect, test } from 'vitest';
import { writeGedcom } from '@/gedcom/write';
import { parseGedcom } from '@/gedcom/parse';
import { toStored } from '@/gedcom/store';
import { latestActionId } from '@/server/dal/action';
import { addRelative, detailsFor, patchDetail } from '@/server/dal/editor';
import { changeParentLink } from '@/server/dal/family';
import { listHistory, personHistory } from '@/server/dal/history';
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
  expect((await listHistory(db, actor)).map(({ summary }) => summary)).toEqual([
    'Linked child of Parent Example',
    'Added partner of Parent Example',
    'Added child of Parent Example',
    'Added the first person',
  ]);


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
  expect((await listHistory(db, actor))[1].summary).toBe('Added spouse of Parent Example');
});

test('adding a parent to one sibling keeps the other in the original family', async () => {
  const db = await migratedEmptyDb();
  const first = await addRelative(db, actor, { name: 'First Example' }, 0);
  const second = await addRelative(db, actor, { anchor: first, relation: 'sibling', name: 'Second Example' }, await latestActionId(db));
  const before = await loadStored(db);
  const original = before.families[0];
  const parent = await addRelative(db, actor, { anchor: first, relation: 'parent', family: original.id,
    name: 'Parent Example', childrenToInclude: [first] }, await latestActionId(db));
  const after = await loadStored(db);
  expect(after.families.find((family) => family.id === original.id)?.children.map((link) => link.personId)).toEqual([second]);
  const newFamily = after.families.find((family) => family.id !== original.id)!;
  expect(newFamily.partners.map((link) => link.personId)).toEqual([parent]);
  expect(newFamily.children.map((link) => link.personId)).toEqual([first]);
  await undoLatest(db, actor, await latestActionId(db));
  expect(await loadStored(db)).toEqual(before);
});

test('merging duplicate spouses consolidates their two families and undo restores each child', async () => {
  const { mergePerson, reviewPersonMerge } = await import('@/server/dal/merge');
  const db = await migratedEmptyDb();
  const first = await addRelative(db, actor, { name: 'First Example' }, 0);
  const spouse = await addRelative(db, actor, { anchor: first, relation: 'spouse', name: 'Spouse Example' }, await latestActionId(db));
  const duplicate = await addRelative(db, actor, { anchor: spouse, relation: 'spouse', name: 'Duplicate Example' }, await latestActionId(db));
  const a = await addRelative(db, actor, { anchor: first, relation: 'child', name: 'Child A' }, await latestActionId(db));
  const b = await addRelative(db, actor, { anchor: duplicate, relation: 'child', name: 'Child B' }, await latestActionId(db));
  const before = await loadStored(db);
  const review = await reviewPersonMerge(db, actor, first, duplicate);
  expect(review.combinedFamilies).toBe(1);
  await mergePerson(db, actor, first, duplicate, review.version);
  const after = await loadStored(db);
  expect(after.families).toHaveLength(1);
  expect(after.families[0].children.map((child) => child.personId)).toEqual([a, b]);
  await undoLatest(db, actor, await latestActionId(db));
  expect(await loadStored(db)).toEqual(before);
});

test('an owner can consolidate two existing records for the same partners without removing a person', async () => {
  const { importIntoEmptyTree } = await import('@/server/dal/imports');
  const { mergeFamilies, reviewFamilyMerge } = await import('@/server/dal/merge');
  const db = await migratedEmptyDb();
  const fixture = Buffer.from([
    '0 HEAD', '1 GEDC', '2 VERS 7.0',
    '0 @I1@ INDI', '1 NAME First Example', '0 @I2@ INDI', '1 NAME Second Example',
    '0 @I3@ INDI', '1 NAME Child A', '0 @I4@ INDI', '1 NAME Child B',
    '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@',
    '0 @F2@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I4@', '0 TRLR', '',
  ].join('\n'));
  await importIntoEmptyTree(db, actor, 'duplicates.ged', fixture, false);
  const before = await loadStored(db);
  const review = await reviewFamilyMerge(db, actor, 'F1', 'F2');
  expect(review.families.map((family) => family.children)).toEqual([['Child A'], ['Child B']]);
  await expect(mergeFamilies(db, { ...actor, role: 'editor' }, 'F1', 'F2', review.version)).rejects.toThrow(/permission/);
  await mergeFamilies(db, actor, 'F1', 'F2', review.version);
  const after = await loadStored(db);
  expect(after.people).toHaveLength(4);
  expect(after.families.map((family) => family.children.map((child) => child.personId))).toEqual([['I3', 'I4']]);
  await undoLatest(db, actor, await latestActionId(db));
  expect(await loadStored(db)).toEqual(before);
});

test('a simultaneous retry returns the original relative and a changed payload is refused', async () => {
  const db = await migratedEmptyDb();
  const parent = await addRelative(db, actor, { name: 'Parent Example' }, 0);
  const version = await latestActionId(db);
  const input = {
    anchor: parent, relation: 'child' as const, name: 'Child Example', requestId: '335e8bed-de9e-4104-be39-babf68fd5416',
    informationSource: '  Family register  ',
  };
  const [first, retry] = await Promise.all([addRelative(db, actor, input, version), addRelative(db, actor, input, version)]);
  expect(first).toBe(retry);
  expect((await loadStored(db)).people).toHaveLength(2);
  expect(await db.selectFrom('editor_requests').select('person_id').execute()).toEqual([{ person_id: first }]);
  await expect(addRelative(db, actor, { ...input, name: 'Different Example' }, await latestActionId(db))).rejects.toThrow(/already used/);
  await expect(addRelative(db, actor, { ...input, informationSource: 'Different source' }, await latestActionId(db)))
    .rejects.toThrow(/already used/);
  const history = await listHistory(db, actor);
  expect(history[0]).toMatchObject({ informationSource: 'Family register', memberName: actor.name });
  expect(history[1].informationSource).toBeNull();
});

test('creating a relative stores the chosen sex and linking an existing person preserves theirs', async () => {
  const db = await migratedEmptyDb();
  const first = await addRelative(db, actor, { name: 'First Example' }, 0);
  const second = await addRelative(db, actor, {
    anchor: first, relation: 'sibling', name: 'Second Example', sex: 'F',
  }, await latestActionId(db));
  await addRelative(db, actor, {
    anchor: first, relation: 'sibling', existing: second, sex: 'M',
  }, await latestActionId(db));
  const { personOf } = await import('@/gedcom/derive');
  const people = (await loadStored(db)).people.map(personOf);
  expect(people.find(({ id }) => id === first)?.sex).toBe('unknown');
  expect(people.find(({ id }) => id === second)?.sex).toBe('female');
});


test('legacy history recovers relationships and historical names without guessing the anchor', async () => {
  const db = await migratedEmptyDb();
  const version = () => latestActionId(db);
  const anchor = await addRelative(db, actor, { name: 'Original Example' }, 0);
  const spouse = await addRelative(db, actor, { anchor, relation: 'spouse', name: 'Spouse Example' }, await version());
  const child = await addRelative(db, actor, { anchor, relation: 'child', name: 'Child Example' }, await version());
  await addRelative(db, actor, { anchor, relation: 'child', name: 'Another Example', otherParentUnknown: true }, await version());
  const legacy = 'Added or linked a relative';
  await db.updateTable('actions').set({ summary: legacy }).where('kind', '=', 'add').execute();
  const token = (await detailsFor(db, actor, anchor))!.token!;
  await patchDetail(db, actor, anchor, undefined, token, { tag: 'NAME', index: 0, value: 'Renamed Example' });

  const history = await listHistory(db, actor);
  expect(history.filter(({ kind }) => kind === 'add').map(({ summary }) => summary)).toEqual([
    'Added child of Original Example',
    'Added child of Original Example and Spouse Example',
    'Added spouse of Original Example',
    'Added the first person',
  ]);
  expect((await personHistory(db, actor, spouse)).find(({ summary }) => summary.startsWith('Added spouse'))?.summary)
    .toBe('Added spouse of Original Example');
  expect((await personHistory(db, actor, child))[0].summary).toBe('Added child of Original Example and Spouse Example');
  expect((await db.selectFrom('actions').select('summary').where('kind', '=', 'add').execute())
    .every(({ summary }) => summary === legacy)).toBe(true);
});
