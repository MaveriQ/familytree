import { beforeEach, expect, test } from 'vitest';
import { acceptInvitation, inviteMember, resendInvitation } from '@/server/dal/members';
import type { InviteSender } from '@/server/auth/invite-sender';
import { withAction } from '@/server/dal/action';
import { memberRow, editor, owner, seeded, viewer } from './helpers';
import { setHomePerson } from '@/server/dal/home';
import { mergePerson } from '@/server/dal/merge';
import { latestActionId } from '@/server/dal/action';
import { readTreeFor } from '@/server/dal/tree';

const fake = () => { const s = { sent: [] as string[],
  async send(email: string) { s.sent.push(email); return `test-inv-${s.sent.length}`; },
  async revoke() {} }; return s satisfies InviteSender & object; };
const NOW = new Date('2027-01-10T12:00:00Z');
const sam = { name: 'Sam Example', email: 'sam@example.com', role: 'editor' as const };
let d: Awaited<ReturnType<typeof seeded>>; let s: ReturnType<typeof fake>;
beforeEach(async () => { d = await seeded('sample.ged'); s = fake(); });

test('an invitation keeps its person', async () => {
  const id = await inviteMember(d, owner, { ...sam, person: 'I1' }, s, NOW);
  expect((await memberRow(d, id)).home_person).toBe('I1');
});
test('an invitation without a person has none', async () => {
  const id = await inviteMember(d, owner, sam, s, NOW);
  expect((await memberRow(d, id)).home_person).toBeNull();
});
test('an unknown or removed person is refused before any email', async () => {
  const GONE = 'That person is no longer in the tree. Pick them again.';
  await expect(inviteMember(d, owner, { ...sam, person: 'I999' }, s, NOW)).rejects.toThrow(GONE);
  await withAction(d, owner, { kind: 'remove', summary: 'gone' }, async (tx) => {
    await tx.updateTable('people').set({ deleted_at: NOW }).where('id', '=', 'I1').execute();
  });
  await expect(inviteMember(d, owner, { ...sam, person: 'I1' }, s, NOW)).rejects.toThrow(GONE);
  expect(s.sent).toEqual([]);
});
test('send again and join keep the link', async () => {
  const id = await inviteMember(d, owner, { ...sam, person: 'I1' }, s, NOW);
  await resendInvitation(d, owner, id, s, NOW);
  await acceptInvitation(d, 'user_sam', [sam.email], { id, revision: (await memberRow(d, id)).revision! }, NOW);
  expect(await memberRow(d, id)).toMatchObject({ status: 'active', home_person: 'I1' });
});

const actions = async () => Number((await d.selectFrom('actions').select(({ fn }) => fn.countAll().as('n')).executeTakeFirstOrThrow()).n);

test('a member sets and clears their own Home Person, with no history entry', async () => {
  const before = await actions(), was = await memberRow(d, 'local-editor');
  expect(await readTreeFor(d, editor)).toMatchObject({ homePerson: null, homeNeverSet: true });
  await setHomePerson(d, editor, 'I1');
  expect(await readTreeFor(d, editor)).toMatchObject({ homePerson: 'I1', homeNeverSet: false });
  expect((await memberRow(d, 'local-viewer')).home_person).toBeNull();
  await setHomePerson(d, editor, null);
  expect(await readTreeFor(d, editor)).toMatchObject({ homePerson: null, homeNeverSet: false });
  expect((await memberRow(d, 'local-editor')).revision).toBe(was.revision);
  expect(await actions()).toBe(before);
});
test('an unknown person is refused; a removed one reads as none and comes back with the person', async () => {
  await expect(setHomePerson(d, viewer, 'I999')).rejects.toThrow('That person is no longer in the tree.');
  await setHomePerson(d, viewer, 'I1');
  const mark = (deleted_at: Date | null) => withAction(d, owner, { kind: 'remove', summary: 'gone' }, async (tx) => {
    await tx.updateTable('people').set({ deleted_at }).where('id', '=', 'I1').execute();
  });
  await mark(NOW);
  expect((await readTreeFor(d, viewer))!.homePerson).toBeNull();
  await mark(null);
  expect((await readTreeFor(d, viewer))!.homePerson).toBe('I1');
});
test('merging two people moves a Home Person to the survivor', async () => {
  const id = await inviteMember(d, owner, { ...sam, person: 'I4' }, s, NOW);
  await mergePerson(d, { ...owner, revision: 0 }, 'I3', 'I4', await latestActionId(d));
  expect((await memberRow(d, id)).home_person).toBe('I3');
});

test('copying an old browser choice never overwrites what the server already has', async () => {
  await setHomePerson(d, editor, 'I3', { onlyIfNeverSet: true });
  await setHomePerson(d, editor, 'I4', { onlyIfNeverSet: true });
  expect((await memberRow(d, 'local-editor')).home_person).toBe('I3');
  await setHomePerson(d, editor, null);
  await setHomePerson(d, editor, 'I1', { onlyIfNeverSet: true });
  expect((await memberRow(d, 'local-editor')).home_person).toBe('');
});
test('changing anything besides the Home Person still needs an action', async () => {
  await expect(d.updateTable('members').set({ home_person: 'I1', name: 'Changed' }).where('id', '=', 'local-editor').execute())
    .rejects.toThrow('every change must belong to an action');
});
