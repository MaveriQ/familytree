import { expect, test } from 'vitest';
import { sql } from 'kysely';
import { latestActionId, SubmittedForApproval, withAction } from '@/server/dal/action';
import { listHistory } from '@/server/dal/history';
import { markDeceased } from '@/server/dal/living';
import { withOperatorAction } from '@/server/dal/operator';
import { Forbidden } from '@/server/errors';
import { addMember, deferred, editor, memberRow, owner, seeded, waitUntilBlocked } from './helpers';

const counts = async (d: Awaited<ReturnType<typeof seeded>>) =>
  (await sql<{ a: number; c: number }>`select (select count(*) from actions)::int a, (select count(*) from changes)::int c`.execute(d)).rows[0];

test('a member whose role changed after their request began cannot write', async () => {
  const d = await seeded('sample.ged');
  const sam = await addMember(d, { role: 'editor' });                 // the request read "editor"
  await withAction(d, owner, { kind: 'access', summary: 'demote' }, (tx) => tx.updateTable('members').set({ role: 'viewer' }).where('id', '=', sam.id).execute());
  const before = await counts(d);
  await expect(markDeceased(d, sam, ['I1'], await latestActionId(d))).rejects.toBeInstanceOf(Forbidden);
  expect(await counts(d)).toEqual(before);
});
test('a removed member cannot write, even with an id the database knows', async () => {
  const d = await seeded('sample.ged');
  const sam = await addMember(d, { role: 'editor' });
  await withAction(d, owner, { kind: 'access', summary: 'remove' }, (tx) => tx.updateTable('members').set({ status: 'removed' }).where('id', '=', sam.id).execute());
  await expect(markDeceased(d, sam, ['I1'], await latestActionId(d))).rejects.toBeInstanceOf(Forbidden);
});
test('a role change waits for a submission in progress without publishing it', async () => {
  const d = await seeded('sample.ged');
  const sam = await addMember(d, { role: 'editor' });
  const held = deferred(), started = deferred();
  const write = withAction(d, sam, { kind: 'mark-deceased', summary: 'w' }, async (tx) => {
    await tx.updateTable('people').set({ placeholder: true }).where('id', '=', 'I1').execute();
    started.resolve();                                // the write now holds the lock
    await held.promise;
  });
  const submission = write.catch((error: unknown) => error);
  await started.promise;
  const demote = withAction(d, owner, { kind: 'access', summary: 'demote' }, (tx) => tx.updateTable('members').set({ role: 'viewer' }).where('id', '=', sam.id).execute());
  await waitUntilBlocked(d);                          // the role change is queued behind the write
  held.resolve();
  expect(await submission).toBeInstanceOf(SubmittedForApproval);
  await demote;
  expect((await d.selectFrom('members').select('role').where('id', '=', sam.id).executeTakeFirstOrThrow()).role).toBe('viewer');
  expect((await d.selectFrom('people').select('placeholder').where('id', '=', 'I1').executeTakeFirstOrThrow()).placeholder).toBe(false);
});
test('an access change does not make a review out of date', async () => {
  const d = await seeded('sample.ged');
  const based = await latestActionId(d);
  await addMember(d, { role: 'viewer' });
  expect(await latestActionId(d)).toBe(based);
});
test('editors do not see access changes in history; owners do', async () => {
  const d = await seeded('sample.ged');
  await addMember(d, { role: 'viewer', email: 'pat@example.com' });
  expect((await listHistory(d, editor)).map((h) => h.kind)).not.toContain('access');
  expect((await listHistory(d, owner)).map((h) => h.kind)).toContain('access');
  expect(JSON.stringify(await listHistory(d, editor))).not.toContain('pat@example.com');
});
test('a summary given as a function is read after the check, so it can describe what the check saw', async () => {
  const d = await seeded('sample.ged');
  let seen = 'before';
  await withAction(d, owner, { kind: 'access', summary: () => `saw ${seen}` }, (tx) => tx.updateTable('members').set({ name: 'Renamed' }).where('id', '=', 'local-viewer').execute(),
    { check: async () => { seen = 'during the check'; } });
  expect((await listHistory(d, owner))[0].summary).toBe('saw during the check');
});
test('joining skips the member check, because the joiner is not yet active', async () => {
  const d = await seeded('sample.ged');
  const pat = await addMember(d, { role: 'editor', status: 'invited' });
  await expect(withAction(d, pat, { kind: 'access', summary: 'x' }, async () => undefined)).rejects.toBeInstanceOf(Forbidden);
  await expect(withAction(d, pat, { kind: 'access', summary: 'x' }, async () => undefined, { joining: true })).resolves.toBeUndefined();
});

// The local command's own write path: it works for an owner who is not an active member, and the web rule stays as it is.
test('an operator plan that throws leaves no action and no change', async () => {
  const d = await seeded('sample.ged');
  const before = await counts(d);
  await expect(withOperatorAction(d, async () => { throw new Error('refused'); })).rejects.toThrow('refused');
  expect(await counts(d)).toEqual(before);
});
test('an operator plan for an invited member writes, attributed to that member', async () => {
  const d = await seeded('sample.ged');
  const pat = await addMember(d, { role: 'owner', status: 'invited', name: 'Pat Example' });
  await withOperatorAction(d, async () => ({ actorId: pat.id, summary: 'reset', run: (tx) => tx.updateTable('members').set({ revision: 1 }).where('id', '=', pat.id).execute() }));
  expect((await memberRow(d, pat.id)).revision).toBe(1);
  const h = (await listHistory(d, owner))[0];
  expect([h.summary, h.memberName]).toEqual(['reset', 'Pat Example']);
});
test('an operator write waits for a write in progress', async () => {
  const d = await seeded('sample.ged');
  const held = deferred(), started = deferred();
  const write = withAction(d, owner, { kind: 'mark-deceased', summary: 'w' }, async (tx) => {
    await tx.updateTable('people').set({ placeholder: true }).where('id', '=', 'I1').execute();
    started.resolve(); await held.promise;
  });
  await started.promise;
  const op = withOperatorAction(d, async () => ({ actorId: 'local-owner', summary: 'op', run: (tx) => tx.updateTable('members').set({ revision: 5 }).where('id', '=', 'local-owner').execute() }));
  await waitUntilBlocked(d);
  held.resolve();
  await Promise.all([write, op]);
  expect((await memberRow(d, 'local-owner')).revision).toBe(5);
});
