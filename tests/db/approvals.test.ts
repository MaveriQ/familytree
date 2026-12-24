import { expect, test } from 'vitest';
import { SubmittedForApproval } from '@/server/dal/action';
import { decideProposal, proposalsFor } from '@/server/dal/approvals';
import { latestActionId } from '@/server/dal/action';
import { addRelative, detailsFor, patchDetail } from '@/server/dal/editor';
import { changeFact } from '@/server/dal/fact-operations';
import { listHistory } from '@/server/dal/history';
import { loadStored } from '@/server/dal/tree';
import { approveSubmission, editor, owner, seededText, viewer } from './helpers';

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

// The rule: changing what is already entered needs approval, unless it is the person who entered it.
type Setup = Awaited<ReturnType<typeof withOwnPerson>>;
const boss = { ...owner, revision: 0 };
async function row({ db }: Setup, member: typeof boss | Setup['actor'], person: string, tag: string, date: string) {
  const details = (await detailsFor(db, member, person))!;
  return { details, row: details.rows.find((r) => r.tag === tag && r.date === date)! };
}
async function redate(s: Setup, member: typeof boss | Setup['actor'], person: string, tag: string, from: string, to: string) {
  const { details, row: r } = await row(s, member, person, tag, from);
  return patchDetail(s.db, member, person, undefined, details.token!, { tag, index: r.index, date: to, place: '' });
}
async function operate(s: Setup, person: string, tag: string, date: string, operation: Parameters<typeof changeFact>[6]) {
  const { details, row: r } = await row(s, s.actor, person, tag, date);
  return changeFact(s.db, s.actor, person, undefined, r.index, details.token!, operation);
}

test('your own entries stay yours to change when there are several of a kind, and after', async () => {
  const s = await withOwnPerson();
  await s.add(s.mine, 'EMIG', '1990');
  await s.add(s.mine, 'EMIG', '2000');
  await redate(s, s.actor, s.mine, 'EMIG', '1990', '1991');
  await redate(s, s.actor, s.mine, 'EMIG', '2000', '2001');
  await operate(s, s.mine, 'EMIG', '2001', { kind: 'prefer' });
  await operate(s, s.mine, 'EMIG', '1991', { kind: 'remove', confirmed: true });
  await redate(s, s.actor, s.mine, 'EMIG', '2001', '2002');   // the only one of its kind again
  expect(await s.dates(s.mine, 'EMIG')).toEqual(['2002']);
  expect(await proposalsFor(s.db, owner, true)).toEqual([]);
});

test('your own entry on someone else’s person, once approved, is yours to change', async () => {
  const s = await withOwnPerson();
  const theirs = (await detailsFor(s.db, boss, 'I1'))!;
  await patchDetail(s.db, boss, 'I1', undefined, theirs.token!, { tag: 'EMIG', index: -1, date: '1960', place: '' });
  await approveSubmission(s.db, s.add('I1', 'EMIG', '1970'));
  await redate(s, s.actor, 'I1', 'EMIG', '1970', '1971');
  await expect(redate(s, s.actor, 'I1', 'EMIG', '1960', '1961')).rejects.toBeInstanceOf(SubmittedForApproval);
  expect(await s.dates('I1', 'EMIG')).toEqual(['1960', '1971']);
});

test('someone else’s entry among several of a kind cannot be changed, removed or reordered without approval', async () => {
  const s = await withOwnPerson();
  const theirs = (await detailsFor(s.db, boss, s.mine))!;
  await patchDetail(s.db, boss, s.mine, undefined, theirs.token!, { tag: 'EMIG', index: -1, date: '1980', place: '' });
  await s.add(s.mine, 'EMIG', '1990');
  await expect(redate(s, s.actor, s.mine, 'EMIG', '1980', '1981')).rejects.toBeInstanceOf(SubmittedForApproval);
  await expect(operate(s, s.mine, 'EMIG', '1980', { kind: 'remove', confirmed: true })).rejects.toBeInstanceOf(SubmittedForApproval);
  await expect(operate(s, s.mine, 'EMIG', '1990', { kind: 'prefer' })).rejects.toBeInstanceOf(SubmittedForApproval);
  expect(await s.dates(s.mine, 'EMIG')).toEqual(['1980', '1990']);
});

test('an entry the owner has since changed is no longer only yours', async () => {
  const s = await withOwnPerson();
  await s.add(s.mine, 'EMIG', '1990');
  await s.add(s.mine, 'EMIG', '2000');
  await redate(s, boss, s.mine, 'EMIG', '1990', '1995');
  await expect(redate(s, s.actor, s.mine, 'EMIG', '1995', '1996')).rejects.toBeInstanceOf(SubmittedForApproval);
});

test('citing a new source for your own fact saves directly, for someone else’s it waits', async () => {
  const s = await withOwnPerson();
  await s.add(s.mine, 'EMIG', '1990');
  await operate(s, s.mine, 'EMIG', '1990', { kind: 'cite', title: 'Family register', author: '', publication: '', page: '', quote: '' });
  const theirs = (await detailsFor(s.db, boss, 'I1'))!;
  await patchDetail(s.db, boss, 'I1', undefined, theirs.token!, { tag: 'EMIG', index: -1, date: '1960', place: '' });
  await expect(operate(s, 'I1', 'EMIG', '1960', { kind: 'cite', title: 'Letter', author: '', publication: '', page: '', quote: '' }))
    .rejects.toBeInstanceOf(SubmittedForApproval);
});

test('a marriage fact saves directly only when the editor added both partners', async () => {
  const s = await withOwnPerson();
  const marry = async (anchor: string, spouse: string) => {
    const id = await addRelative(s.db, s.actor, { anchor, relation: 'spouse', name: spouse }, await latestActionId(s.db)) as string;
    const family = (await loadStored(s.db)).families.find((f) => f.partners.some((p) => p.personId === id))!;
    const details = (await detailsFor(s.db, s.actor, id, family.id))!;
    return patchDetail(s.db, s.actor, id, family.id, details.token!, { tag: 'ENGA', index: -1, date: '2010', place: '' });
  };
  await marry(s.mine, 'Cy Example');
  await expect(marry('I1', 'Di Example')).rejects.toBeInstanceOf(SubmittedForApproval);
});

test('adding makes a value yours until someone else rewrites it, and an approved correction does not', async () => {
  const s = await withOwnPerson();
  await s.add(s.mine, 'EMIG', '1990');
  await redate(s, boss, s.mine, 'EMIG', '1990', '1995');                     // the owner's correction
  await expect(redate(s, s.actor, s.mine, 'EMIG', '1995', '1990')).rejects.toBeInstanceOf(SubmittedForApproval);
  const theirs = (await detailsFor(s.db, boss, 'I1'))!;
  await patchDetail(s.db, boss, 'I1', undefined, theirs.token!, { tag: 'EMIG', index: -1, date: '1960', place: '' });
  await approveSubmission(s.db, redate(s, s.actor, 'I1', 'EMIG', '1960', '1961'));
  await expect(redate(s, s.actor, 'I1', 'EMIG', '1961', '1962')).rejects.toBeInstanceOf(SubmittedForApproval);
});

test('an editor links people they added, without approval, and nobody else’s', async () => {
  const s = await withOwnPerson();                                  // Ada (I1) is the owner's; Bo is the editor's
  const add = async (member: typeof boss | Setup['actor'], anchor: string, relation: 'child' | 'spouse', name: string) =>
    await addRelative(s.db, member, { anchor, relation, name }, await latestActionId(s.db)) as string;
  const link = async (anchor: string, relation: 'child' | 'spouse' | 'sibling', existing: string) =>
    addRelative(s.db, s.actor, { anchor, relation, existing }, await latestActionId(s.db));
  const cy = await add(s.actor, 'I1', 'child', 'Cy Example');
  const di = await add(s.actor, 'I1', 'child', 'Di Example');
  const gil = await add(s.actor, di, 'spouse', 'Gil Example');     // no recorded parents
  const theirs = await add(boss, 'I1', 'spouse', 'Fay Example');

  await link(s.mine, 'spouse', cy);                                 // two of their own become a couple
  await link(s.mine, 'child', gil);                                 // and get one of their own as a child
  expect(await proposalsFor(s.db, owner, true)).toEqual([]);

  await expect(link(di, 'spouse', theirs)).rejects.toBeInstanceOf(SubmittedForApproval);
  await expect(link(di, 'spouse', 'I1')).rejects.toBeInstanceOf(SubmittedForApproval);
  await expect(link(s.mine, 'child', theirs)).rejects.toBeInstanceOf(SubmittedForApproval);
});
