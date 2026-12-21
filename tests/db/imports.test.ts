import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { allSuggested, answersFor, idOf, sample, second } from '../fixtures/stored';
import { Forbidden, loadStored } from '@/server/dal/tree';
import { applyPendingImport, originalFile, reviewImport, uploadImport } from '@/server/dal/imports';
import { dump, reverseAction } from './reverse';
import { editor, freshDb, owner, seeded, touchTree, viewer } from './helpers';

const file = (n: string) => readFileSync(`tests/fixtures/${n}`);
const chosenAnswers = answersFor(sample, second);
const twoToOne = idOf(second, 'Saalma');

async function importAll(d: Awaited<ReturnType<typeof freshDb>>, member: typeof owner, name: string, matches: Record<string, string> = {}) {
  const id = await uploadImport(d, member, name, file(name.split('/').pop()!));
  const first = await reviewImport(d, member, id, {});
  const m = Object.keys(matches).length ? matches : Object.fromEntries(first.review.questions.map((q) => [q.incomingId, q.likely!]));
  const { review, based } = await reviewImport(d, member, id, m);
  await applyPendingImport(d, member, id, allSuggested(review, m), based);
  return id;
}

test('upload, review, apply: one action; the original kept unchanged', async () => {
  const d = await seeded('sample.ged');
  const bytes = file('second.ged');
  const id = await uploadImport(d, owner, 'second.ged', bytes);
  const { review, based } = await reviewImport(d, owner, id, chosenAnswers);
  const res = await applyPendingImport(d, owner, id, allSuggested(review, chosenAnswers), based);
  expect(res).toMatchObject({ actionId: expect.any(Number) });
  expect(await d.selectFrom('actions').where('kind', '=', 'import').select('id').execute()).toHaveLength(2);   // seeding was one
  expect((await d.selectFrom('actions').select('summary').orderBy('id', 'desc').executeTakeFirstOrThrow()).summary).toMatch(/^Imported second\.ged: 0 new people, \d+ details$/);
  expect(Buffer.from((await originalFile(d, owner, id)).bytes)).toEqual(bytes);
  expect(await d.selectFrom('actions').select(['kind', 'summary']).where('kind', '=', 'export').execute())
    .toEqual([{ kind: 'export', summary: 'Exported original import second.ged' }]);
});
test('a tree that changed after the review is not changed by apply', async () => {
  const d = await seeded('sample.ged');
  const id = await uploadImport(d, owner, 'second.ged', file('second.ged'));
  const { review, based } = await reviewImport(d, owner, id, chosenAnswers);
  await touchTree(d, owner);
  const before = await loadStored(d);
  expect(await applyPendingImport(d, owner, id, allSuggested(review, chosenAnswers), based)).toEqual({ stale: true });
  expect(await loadStored(d)).toEqual(before);
});
test('the same review submitted twice at once: one applies, the other changes nothing', async () => {
  const d = await seeded('sample.ged');
  const id = await uploadImport(d, owner, 'second.ged', file('second.ged'));
  const { review, based } = await reviewImport(d, owner, id, chosenAnswers);
  const dec = allSuggested(review, chosenAnswers);
  const [a, b] = await Promise.all([applyPendingImport(d, owner, id, dec, based), applyPendingImport(d, owner, id, dec, based)]);
  expect([a, b].filter((r) => 'actionId' in r)).toHaveLength(1);
  expect([a, b].filter((r) => 'stale' in r || 'alreadyApplied' in r)).toHaveLength(1);
  expect(await d.selectFrom('actions').where('kind', '=', 'import').select('id').execute()).toHaveLength(2);   // seeding + one
});
test('two different imports reviewed against the same tree: one applies, the other is stale', async () => {
  const d = await seeded('sample.ged');
  const one = await uploadImport(d, owner, 'second.ged', file('second.ged'));
  const two = await uploadImport(d, owner, 'third.ged', file('third.ged'));
  const r1 = await reviewImport(d, owner, one, chosenAnswers), r2 = await reviewImport(d, owner, two, {});
  const results = await Promise.all([
    applyPendingImport(d, owner, one, allSuggested(r1.review, chosenAnswers), r1.based),
    applyPendingImport(d, owner, two, allSuggested(r2.review, {}), r2.based)]);
  expect(results.filter((r) => 'actionId' in r)).toHaveLength(1);
  expect(results.filter((r) => 'stale' in r)).toHaveLength(1);
});
test('a review applied straight after it is made is not rejected as stale by its own history', async () => {
  const d = await seeded('sample.ged');
  const id = await uploadImport(d, owner, 'second.ged', file('second.ged'));
  const { review, based } = await reviewImport(d, owner, id, chosenAnswers);
  expect(await applyPendingImport(d, owner, id, allSuggested(review, chosenAnswers), based)).toMatchObject({ actionId: expect.any(Number) });
});
test('an import that changes nothing is audited without advancing the tree revision', async () => {
  const d = await seeded('sample.ged');
  const id = await uploadImport(d, owner, 'sample.ged', file('sample.ged'));
  const { review, based } = await reviewImport(d, owner, id, {});
  expect(review.nothingNew).toBe(true);
  expect(await applyPendingImport(d, owner, id, allSuggested(review, {}), based)).toEqual({ unchanged: true });
  expect(await d.selectFrom('actions').select(['kind', 'summary']).where('kind', '=', 'import-no-change').execute())
    .toEqual([{ kind: 'import-no-change', summary: 'Imported sample.ged: no tree changes' }]);
  expect((await reviewImport(d, owner, await uploadImport(d, owner, 'sample.ged', file('sample.ged')))).based).toBe(based);
});
test('a failure part way through leaves the tree as it was', async () => {
  const d = await seeded('sample.ged');
  const id = await uploadImport(d, owner, 'second.ged', file('second.ged'));
  const { review, based } = await reviewImport(d, owner, id, chosenAnswers);
  const before = await loadStored(d);
  await expect(applyPendingImport(d, owner, id, { ...allSuggested(review, chosenAnswers), matches: { ...chosenAnswers, [twoToOne]: 'I3' } }, based)).rejects.toThrow();
  expect(await loadStored(d)).toEqual(before);
  expect((await d.selectFrom('imports').select('status').where('id', '=', id).executeTakeFirstOrThrow()).status).toBe('pending');
});
test('a broken file names its line and stores nothing', async () => {
  const d = await freshDb();
  await expect(uploadImport(d, owner, 'bad.ged', Buffer.from('0 HEAD\n1 GEDC\n2 VERS 5.5.1\n0 @I1@ INDI\n2 NAME x\n0 TRLR')))
    .rejects.toMatchObject({ line: 5 });
  expect(await d.selectFrom('imports').selectAll().execute()).toEqual([]);
});
test('viewers and editors cannot import; editors cannot download originals', async () => {
  const d = await seeded('sample.ged');
  await expect(uploadImport(d, viewer, 'x.ged', file('second.ged'))).rejects.toBeInstanceOf(Forbidden);
  await expect(uploadImport(d, editor, 'x.ged', file('second.ged'))).rejects.toBeInstanceOf(Forbidden);
  const id = await importAll(d, owner, 'tests/fixtures/second.ged');
  await expect(originalFile(d, editor, id)).rejects.toBeInstanceOf(Forbidden);
});
test('the whole import can be reversed from history', async () => {
  const d = await seeded('sample.ged');
  const before = await dump(d);
  const id = await importAll(d, owner, 'tests/fixtures/second.ged');
  const action = (await d.selectFrom('imports').where('id', '=', id).select('action_id').executeTakeFirstOrThrow()).action_id!;
  await reverseAction(d, action);
  expect(await dump(d)).toEqual(before);
});
test('only the member who uploaded a file can review it', async () => {
  const d = await seeded('sample.ged');
  const id = await uploadImport(d, owner, 'second.ged', file('second.ged'));
  await expect(reviewImport(d, editor, id, {})).rejects.toBeInstanceOf(Forbidden);
  await expect(reviewImport(d, owner, id, {})).resolves.toBeDefined();
});
