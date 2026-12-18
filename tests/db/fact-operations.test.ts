import { expect, test } from 'vitest';
import { parseGedcom } from '@/gedcom/parse';
import { toStored } from '@/gedcom/store';
import { writeGedcom } from '@/gedcom/write';
import { addRelative, detailsFor, patchDetail, setPersonStatus } from '@/server/dal/editor';
import { changeFact } from '@/server/dal/fact-operations';
import { loadStored } from '@/server/dal/tree';
import { latestActionId } from '@/server/dal/action';
import { undoLatest } from '@/server/dal/undo';
import { migratedEmptyDb, owner, viewer } from './helpers';

const actor = { ...owner, revision: 0 };

test('citation, preferred name and name parts retain evidence in both GEDCOM versions', async () => {
  const db = await migratedEmptyDb();
  const person = await addRelative(db, actor, { name: 'Sample Example' }, 0);
  const details = async () => (await detailsFor(db, actor, person))!;
  await patchDetail(db, actor, person, undefined, (await details()).token!, { tag: 'NAME', index: -1, value: 'Preferred Example' });
  await changeFact(db, actor, person, undefined, 1, (await details()).token!, {
    kind: 'cite', title: 'Synthetic family register', author: 'Example registrar', page: 'Page 5', quote: 'The original wording.',
  });
  await changeFact(db, actor, person, undefined, 1, (await details()).token!, { kind: 'prefer' });
  await changeFact(db, actor, person, undefined, 0, (await details()).token!, {
    kind: 'name-parts', fields: { GIVN: 'Preferred', SURN: 'Example' },
  });
  expect((await details()).name).toBe('Preferred Example');
  expect((await details()).rows[0].citations[0]).toMatchObject({ page: 'Page 5', quote: 'The original wording.' });
  const stored = await loadStored(db);
  for (const dialect of ['5.5.1', '7.0'] as const) {
    const roundTrip = toStored(parseGedcom(writeGedcom(stored, dialect).text)).stored;
    const name = roundTrip.people[0].units[0].node;
    const source = name.children.find((entry) => entry.tag === 'SOUR')!;
    expect(roundTrip.records.find((entry) => entry.id === source.ref)?.units[0].node.value).toBe('Synthetic family register');
    expect(name.children).toContainEqual({ tag: 'GIVN', value: 'Preferred', children: [] });
  }
  await setPersonStatus(db, actor, person, (await details()).token!, 'deceased', true);
  const visible = await detailsFor(db, viewer, person);
  expect(JSON.stringify(visible)).not.toContain('Synthetic family register');
  expect(visible?.sources).toEqual([]);
  const beforeRemoval = await loadStored(db);
  await changeFact(db, actor, person, undefined, 0, (await details()).token!, { kind: 'remove', confirmed: true });
  expect((await details()).name).toBe('Sample Example');
  expect((await loadStored(db)).records).toHaveLength(1);
  await undoLatest(db, actor, await latestActionId(db));
  expect(await loadStored(db)).toEqual(beforeRemoval);
});

test('saving with an old fact token cannot attach a citation to another occurrence', async () => {
  const db = await migratedEmptyDb();
  const person = await addRelative(db, actor, { name: 'Sample Example' }, 0);
  const first = (await detailsFor(db, actor, person))!;
  await patchDetail(db, actor, person, undefined, first.token!, { tag: 'NAME', index: -1, value: 'Alternate Example' });
  await expect(changeFact(db, actor, person, undefined, 0, first.token!, { kind: 'cite', title: 'Stale source' })).rejects.toThrow(/changed/);
  expect((await loadStored(db)).records).toEqual([]);
});
