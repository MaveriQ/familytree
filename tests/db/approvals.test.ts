import { expect, test } from 'vitest';
import { SubmittedForApproval } from '@/server/dal/action';
import { decideProposal, proposalsFor } from '@/server/dal/approvals';
import { detailsFor, patchDetail } from '@/server/dal/editor';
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
