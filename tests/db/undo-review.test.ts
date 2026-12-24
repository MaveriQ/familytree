import { expect, test } from 'vitest';
import { importIntoEmptyTree, originalFile } from '@/server/dal/imports';
import { AccessError, Forbidden } from '@/server/errors';
import { latestActionId } from '@/server/dal/action';
import { addRelative, detailsFor, patchDetail } from '@/server/dal/editor';
import { applyUndo, reviewUndo } from '@/server/dal/undo';
import { loadStored } from '@/server/dal/tree';
import { approveSubmission, migratedEmptyDb, owner, editor, freshDb } from './helpers';

const actingOwner = { ...owner, revision: 0 };
const actingEditor = { ...editor, revision: 0 };
const fixture = Buffer.from('0 HEAD\n1 GEDC\n2 VERS 7.0\n0 @I1@ INDI\n1 NAME Test /Example/\n1 BIRT\n2 DATE 1920\n2 PLAC Old Town\n0 TRLR\n');

async function editBirth(db: Awaited<ReturnType<typeof freshDb>>, actor: typeof actingOwner, date: string, place: string) {
  const details = (await detailsFor(db, actor, 'I1'))!;
  const index = details.rows.find((row) => row.tag === 'BIRT')!.index;
  const save = patchDetail(db, actor, 'I1', undefined, details.token!, { tag: 'BIRT', index, date, place });
  if (actor.role === 'editor') await approveSubmission(db, save);
  else await save;
  return Number(await latestActionId(db));
}

test('older undo restores a birth date and keeps another editor’s later place', async () => {
  const db = await freshDb();
  await importIntoEmptyTree(db, actingOwner, 'synthetic.ged', fixture, false);
  const edit = await editBirth(db, actingOwner, '1930', 'Old Town');
  await editBirth(db, actingEditor, '1930', 'New Town');

  const review = await reviewUndo(db, actingOwner, edit);
  expect(review.blocked).toBe(false);
  expect(review.affectedRows).toBe(1);
  expect(review.later).toHaveLength(1);
  expect(review.later[0].author).toBe(actingEditor.name);
  await applyUndo(db, actingOwner, edit, review.version, []);
  const birth = (await detailsFor(db, actingOwner, 'I1'))!.rows.find((row) => row.tag === 'BIRT');
  expect(birth).toMatchObject({ date: '1920', place: 'New Town' });
  const reversal = Number(await latestActionId(db));
  await expect(reviewUndo(db, actingOwner, edit)).rejects.toThrow('already undone');
  const redo = await reviewUndo(db, actingEditor, reversal);
  await approveSubmission(db, applyUndo(db, actingEditor, reversal, redo.version, []));
  expect((await detailsFor(db, actingOwner, 'I1'))!.rows.find((row) => row.tag === 'BIRT'))
    .toMatchObject({ date: '1930', place: 'New Town' });
});

test('conflicts show all three values and an old choice is refused after another save', async () => {
  const db = await freshDb();
  await importIntoEmptyTree(db, actingOwner, 'synthetic.ged', fixture, false);
  const edit = await editBirth(db, actingOwner, '1930', 'Old Town');
  await editBirth(db, actingEditor, '1940', 'New Town');

  const oldReview = await reviewUndo(db, actingOwner, edit);
  expect(oldReview.conflicts).toHaveLength(1);
  expect(oldReview.conflicts[0]).toMatchObject({ before: '1920', saved: '1930', current: '1940' });
  await expect(applyUndo(db, actingOwner, edit, oldReview.version, [])).rejects.toBeInstanceOf(AccessError);
  await editBirth(db, actingEditor, '1950', 'New Town');
  await expect(applyUndo(db, actingOwner, edit, oldReview.version, [JSON.stringify(oldReview.conflicts[0].path)])).rejects.toThrow(/tree changed/i);
  const review = await reviewUndo(db, actingOwner, edit);
  await applyUndo(db, actingOwner, edit, review.version, [JSON.stringify(review.conflicts[0].path)]);
  expect((await detailsFor(db, actingOwner, 'I1'))!.rows.find((row) => row.tag === 'BIRT'))
    .toMatchObject({ date: '1920', place: 'New Town' });
});

test('refuses an older structural reversal after a dependent child was added', async () => {
  const db = await migratedEmptyDb();
  const parent = await addRelative(db, actingOwner, { name: 'Parent Example' }, 0);
  const addition = Number(await latestActionId(db));
  await addRelative(db, actingOwner, { anchor: parent, name: 'Child Example', relation: 'child' }, addition);
  const review = await reviewUndo(db, actingOwner, addition);
  expect(review.blocked).toBe(true);
  await expect(applyUndo(db, actingOwner, addition, review.version, [])).rejects.toBeInstanceOf(AccessError);
  expect((await loadStored(db)).people).toHaveLength(2);
});

test('undoing the first import keeps the exact archived original and applied receipt', async () => {
  const db = await freshDb();
  await importIntoEmptyTree(db, actingOwner, 'synthetic.ged', fixture, false);
  const id = Number(await latestActionId(db));
  const receipt = await db.selectFrom('imports').selectAll().executeTakeFirstOrThrow();
  await applyUndo(db, actingOwner, id, id, []);
  expect((await loadStored(db)).people).toHaveLength(0);
  expect(await db.selectFrom('imports').select(['action_id', 'status']).executeTakeFirstOrThrow())
    .toEqual({ action_id: id, status: 'applied' });
  expect(Buffer.from((await originalFile(db, actingOwner, receipt.id)).bytes)).toEqual(fixture);
});

test('an editor cannot undo an owner’s reversal of a merge', async () => {
  const db = await freshDb();
  const a = await addRelative(db, actingOwner, { name: 'A Example' }, 0);
  const b = await addRelative(db, actingOwner, { anchor: a, relation: 'sibling', name: 'B Example' }, Number(await latestActionId(db)));
  const { mergePerson } = await import('@/server/dal/merge');
  await mergePerson(db, actingOwner, a, b, Number(await latestActionId(db)));
  const merge = Number(await latestActionId(db));
  await applyUndo(db, actingOwner, merge, merge, []);
  const undo = Number(await latestActionId(db));
  await expect(reviewUndo(db, actingEditor, undo)).rejects.toBeInstanceOf(Forbidden);
});

test('stale forms editing separate birth fields save safely, while overwrite asks again after a third edit', async () => {
  const db = await freshDb();
  await importIntoEmptyTree(db, actingOwner, 'synthetic.ged', fixture, false);
  const { DetailConflict } = await import('@/server/dal/editor');
  const initial = (await detailsFor(db, actingEditor, 'I1'))!;
  const index = initial.rows.find((row) => row.tag === 'BIRT')!.index;
  await editBirth(db, actingOwner, '1930', 'Old Town');
  await approveSubmission(db, patchDetail(db, actingEditor, 'I1', undefined, initial.token!, { tag: 'BIRT', index, date: '1920', place: 'New Town' }));
  const merged = (await detailsFor(db, actingEditor, 'I1'))!;
  expect(merged.rows.find((row) => row.tag === 'BIRT')).toMatchObject({ date: '1930', place: 'New Town' });

  const draft = { tag: 'BIRT', index, date: '1940', place: 'Old Town' };
  const error = await patchDetail(db, actingEditor, 'I1', undefined, initial.token!, draft).catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(DetailConflict);
  await editBirth(db, actingOwner, '1950', 'New Town');
  await expect(patchDetail(db, actingEditor, 'I1', undefined, initial.token!, draft, (error as InstanceType<typeof DetailConflict>).currentToken))
    .rejects.toBeInstanceOf(DetailConflict);
  const latest = (await detailsFor(db, actingEditor, 'I1'))!;
  await approveSubmission(db, patchDetail(db, actingEditor, 'I1', undefined, initial.token!, draft, latest.token!));
  expect((await detailsFor(db, actingEditor, 'I1'))!.rows.find((row) => row.tag === 'BIRT'))
    .toMatchObject({ date: '1940', place: 'New Town' });
});
