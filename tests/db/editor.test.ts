import { expect, test } from 'vitest';
import { migratedEmptyDb, seeded, owner, viewer } from './helpers';
import { addRelative, detailsFor, patchDetail } from '@/server/dal/editor';
import { latestActionId } from '@/server/dal/action';
import { undoLatest } from '@/server/dal/undo';
import { loadStored } from '@/server/dal/tree';

const actor = { ...owner, revision: 0 };

test('a name-only sibling is saved with one family link and reverses through audited history', async () => {
  const db = await seeded('sample.ged');
  const before = await loadStored(db);
  const anchor = before.people.find((p) => !before.families.some((f) => f.children.some((link) => link.personId === p.id)))!.id;
  const id = await addRelative(db, actor, { anchor, name: 'New Example', relation: 'sibling' }, Number(await latestActionId(db)));
  const after = await loadStored(db);
  expect(after.people.some((p) => p.id === id)).toBe(true);
  expect(after.families.filter((f) => f.children.some((child) => child.personId === id))).toHaveLength(1);
  await undoLatest(db, actor, Number(await latestActionId(db)));
  expect(await loadStored(db)).toEqual(before);
});

test('a stale field save is refused and a viewer cannot mutate even with an edit token', async () => {
  const db = await seeded('sample.ged');
  const id = (await loadStored(db)).people[0].id;
  const details = (await detailsFor(db, actor, id))!;
  const patch = { tag: 'NAME' as const, index: details.rows.find((row) => row.tag === 'NAME')!.index, value: 'Edited Example' };
  await expect(patchDetail(db, { ...viewer, revision: 0 }, id, undefined, details.token!, patch)).rejects.toThrow(/permission/);
  await patchDetail(db, actor, id, undefined, details.token!, patch);
  await expect(patchDetail(db, actor, id, undefined, details.token!, { ...patch, value: 'Older draft' })).rejects.toThrow(/changed/);
  expect((await detailsFor(db, actor, id))!.name).toBe('Edited Example');
});

test('the owner can merge an compatible duplicate and reverse it with original facts and links', async () => {
  const { mergePerson, reviewPersonMerge } = await import('@/server/dal/merge');
  const db = await migratedEmptyDb();
  const anchor = await addRelative(db, actor, { name: 'Original Example' }, 0);
  const duplicate = await addRelative(db, actor, { anchor, name: 'Duplicate Example', relation: 'sibling' }, Number(await latestActionId(db)));
  const before = await loadStored(db);
  const review = await reviewPersonMerge(db, actor, anchor, duplicate);
  await expect(mergePerson(db, { ...actor, role: 'editor' }, anchor, duplicate, review.version)).rejects.toThrow(/permission/);
  await mergePerson(db, actor, anchor, duplicate, review.version);
  expect((await loadStored(db)).people.some((person) => person.id === duplicate)).toBe(false);
  await undoLatest(db, actor, Number(await latestActionId(db)));
  expect(await loadStored(db)).toEqual(before);
});

test('deleting an isolated person and undoing it restores the recorded identity', async () => {
  const { removeFromTree, reviewRemoval } = await import('@/server/dal/remove');
  const db = await migratedEmptyDb();
  const person = await addRelative(db, actor, { name: 'Sample Example' }, 0);
  const before = await loadStored(db);
  const review = await reviewRemoval(db, actor, { person });
  await removeFromTree(db, actor, { person }, review.version);
  expect((await loadStored(db)).people).toHaveLength(0);
  await undoLatest(db, actor, Number(await latestActionId(db)));
  expect(await loadStored(db)).toEqual(before);
});

test('search results never use a viewer’s hidden alternate names', async () => {
  const { findPeople } = await import('@/server/dal/search');
  const db = await migratedEmptyDb();
  const person = await addRelative(db, actor, { name: 'Visible Example' }, 0);
  await patchDetail(db, actor, person, undefined, (await detailsFor(db, actor, person))!.token!,
    { tag: 'NAME', index: -1, value: 'Secret Alias' });
  expect((await findPeople(db, actor, 'Secret Alias')).results.map((row) => row.id)).toEqual([person]);
  expect((await findPeople(db, viewer, 'Secret Alias')).results).toEqual([]);
  expect((await findPeople(db, viewer, 'Visible Example')).results.map((row) => row.id)).toEqual([person]);
});

test('adds a dated occupation and retains its payload when editing the date', async () => {
  const db = await migratedEmptyDb();
  const person = await addRelative(db, actor, { name: 'Sample Example' }, 0);
  const token = (await detailsFor(db, actor, person))!.token!;
  await patchDetail(db, actor, person, undefined, token,
    { tag: 'OCCU', index: -1, description: 'Carpenter', date: 'about 1930', place: 'Somewhere' });
  const details = (await detailsFor(db, actor, person))!;
  const occupation = details.rows.find((row) => row.tag === 'OCCU')!;
  expect(occupation).toMatchObject({ value: 'Carpenter', date: 'ABT 1930', place: 'Somewhere' });
  await patchDetail(db, actor, person, undefined, details.token!,
    { tag: 'OCCU', index: occupation.index, date: 'after the move', place: 'Somewhere' });
  expect((await detailsFor(db, actor, person))!.rows.find((row) => row.tag === 'OCCU'))
    .toMatchObject({ value: 'Carpenter', date: 'after the move' });
});
