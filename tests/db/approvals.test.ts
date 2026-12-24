import { expect, test } from 'vitest';
import { SubmittedForApproval } from '@/server/dal/action';
import { decideProposal, proposalsFor } from '@/server/dal/approvals';
import { latestActionId } from '@/server/dal/action';
import { addRelative, detailsFor, patchDetail } from '@/server/dal/editor';
import { listHistory } from '@/server/dal/history';
import { editor, owner, seededText, viewer } from './helpers';

test('an editor adds a date to someone else’s birth fact, then can correct their date directly', async () => {
  const db = await seededText('0 HEAD\n1 GEDC\n2 VERS 7.0\n0 @I1@ INDI\n1 NAME Ada /Example/\n1 BIRT\n2 PLAC Lahore\n0 TRLR\n');
  const actor = { ...editor, revision: 0 };
  const edit = async (member: typeof actor, date: string, place = 'Lahore') => {
    const details = (await detailsFor(db, member, 'I1'))!;
    const birth = details.rows.find((row) => row.tag === 'BIRT')!;
    return patchDetail(db, member, 'I1', undefined, details.token!, { tag: 'BIRT', index: birth.index, date, place });
  };
  await expect(edit(actor, '1900')).rejects.toBeInstanceOf(SubmittedForApproval);
  expect((await detailsFor(db, owner, 'I1'))?.rows.find((row) => row.tag === 'BIRT')?.date).toBe('');
  await expect(proposalsFor(db, viewer, false)).rejects.toThrow();
  const [proposal] = await proposalsFor(db, owner, true);
  const id = Number(proposal.id);
  await expect(decideProposal(db, actor, id, true, '')).rejects.toThrow();
  expect(await decideProposal(db, owner, id, true, '')).toBe('approved');
  expect(await decideProposal(db, owner, id, true, '')).toBe('approved');
  await expect(edit(actor, '1901')).resolves.toBeUndefined();
  const history = await listHistory(db, owner);
  expect(history.filter((entry) => entry.approvedBy === owner.name)).toHaveLength(1);
  await expect(edit(actor, '1901', 'Karachi')).rejects.toBeInstanceOf(SubmittedForApproval);
  const [pending] = await proposalsFor(db, owner, true);
  await edit({ ...owner, revision: 0 }, '1901', 'Islamabad');
  expect(await decideProposal(db, owner, Number(pending.id), true, '')).toBe('stale');
});

test('a proposal preserves an independent edit and becomes stale if its own field changes and is restored', async () => {
  const db = await seededText('0 HEAD\n1 GEDC\n2 VERS 7.0\n0 @I1@ INDI\n1 NAME Ada /Example/\n1 BIRT\n2 DATE 1900\n2 PLAC Lahore\n0 TRLR\n');
  const actor = { ...editor, revision: 0 };
  const haris = { ...owner, revision: 0 };
  async function update(member: typeof actor, date: string, place: string) {
    const details = (await detailsFor(db, member, 'I1'))!;
    const birth = details.rows.find((row) => row.tag === 'BIRT')!;
    return patchDetail(db, member, 'I1', undefined, details.token!, { tag: 'BIRT', index: birth.index, date, place });
  }
  await expect(update(actor, '1901', 'Lahore')).rejects.toBeInstanceOf(SubmittedForApproval);
  const [independent] = await proposalsFor(db, owner, true);
  await update(haris, '1900', 'Karachi');
  expect(await decideProposal(db, haris, Number(independent.id), true, '')).toBe('approved');
  expect((await detailsFor(db, owner, 'I1'))?.rows.find((row) => row.tag === 'BIRT'))
    .toMatchObject({ date: '1901', place: 'Karachi' });
  await expect(update(actor, '1902', 'Karachi')).rejects.toBeInstanceOf(SubmittedForApproval);
  const [conflicting] = await proposalsFor(db, owner, true);
  await update(haris, '1903', 'Karachi');
  await update(haris, '1901', 'Karachi');
  expect(await decideProposal(db, haris, Number(conflicting.id), true, '')).toBe('stale');
});

/** An editor, and a person they have just added beside someone else's. */
async function withOwnPerson() {
  const db = await seededText('0 HEAD\n1 GEDC\n2 VERS 7.0\n0 @I1@ INDI\n1 NAME Ada /Example/\n0 TRLR\n');
  const actor = { ...editor, revision: 0 };
  const mine = await addRelative(db, actor, { anchor: 'I1', relation: 'child', name: 'Bo Example' }, await latestActionId(db));
  const add = async (person: string, tag: string, date: string) => {
    const details = (await detailsFor(db, actor, person))!;
    return patchDetail(db, actor, person, undefined, details.token!, { tag, index: -1, date, place: '' });
  };
  const dates = async (person: string, tag: string) => (await detailsFor(db, owner, person))!.rows.filter((row) => row.tag === tag).map((row) => row.date);
  return { db, actor, mine: mine as string, add, dates };
}

test('an editor adds facts to a person they added, without approval', async () => {
  const { db, mine, add, dates } = await withOwnPerson();
  await add(mine, 'BIRT', '1990');
  await add(mine, 'CHR', '1991');
  await add(mine, 'EMIG', '1992');
  expect(await dates(mine, 'BIRT')).toEqual(['1990']);
  expect(await proposalsFor(db, owner, true)).toEqual([]);
});

test('a new fact on someone else’s person still waits for approval', async () => {
  const { db, add, dates } = await withOwnPerson();
  await expect(add('I1', 'BIRT', '1960')).rejects.toBeInstanceOf(SubmittedForApproval);
  expect(await dates('I1', 'BIRT')).toEqual([]);
  expect(await proposalsFor(db, owner, true)).toHaveLength(1);
});

test('an editor adds a second fact of the same kind to a person they added', async () => {
  const { db, mine, add, dates } = await withOwnPerson();
  await add(mine, 'EMIG', '1990');
  await add(mine, 'EMIG', '2000');
  await add(mine, 'EMIG', '2010');
  expect(await dates(mine, 'EMIG')).toEqual(['1990', '2000', '2010']);
  expect(await proposalsFor(db, owner, true)).toEqual([]);
});

test('changing someone else’s entry among repeated facts on your person still waits for approval', async () => {
  const { db, actor, mine, add, dates } = await withOwnPerson();
  const boss = { ...owner, revision: 0 };
  const details = (await detailsFor(db, boss, mine))!;
  await patchDetail(db, boss, mine, undefined, details.token!, { tag: 'EMIG', index: -1, date: '1980', place: '' });
  await add(mine, 'EMIG', '1990');
  const now = (await detailsFor(db, actor, mine))!;
  const theirs = now.rows.find((row) => row.tag === 'EMIG')!;
  await expect(patchDetail(db, actor, mine, undefined, now.token!, { tag: 'EMIG', index: theirs.index, date: '1981', place: '' }))
    .rejects.toBeInstanceOf(SubmittedForApproval);
  expect(await dates(mine, 'EMIG')).toEqual(['1980', '1990']);
});
