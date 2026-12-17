import { beforeEach, expect, test } from 'vitest';
import { acceptInvitation, cancelInvitation, changeRole, inviteMember, pendingInvitationFor, resendInvitation } from '@/server/dal/members';
import { listHistory } from '@/server/dal/history';
import { testInviteSender as s } from '@/server/auth/invite-sender';
import { addMember, freshDb, holdTreeLock, memberRow, owner, waitUntilBlocked } from './helpers';

const NOW = new Date('2027-01-10T12:00:00Z'), DAY = 86_400_000;
const at = (days: number) => new Date(NOW.getTime() + days * DAY);
let d: Awaited<ReturnType<typeof freshDb>>; let id: string;
beforeEach(async () => { d = await freshDb(); id = await inviteMember(d, owner, { name: 'Sam Example', email: 'sam@example.com', role: 'editor' }, s, NOW); });

// every call below shows the invitation as it was displayed: { id, revision }
const shown = (rev = 0) => ({ id, revision: rev });
const join = (userId: string, emails: string[], when: Date, rev = 0) => acceptInvitation(d, userId, emails, shown(rev), when);

test('the invited address joins with the role it was given, recorded under their own name', async () => {
  expect(await pendingInvitationFor(d, ['sam@example.com'], at(1))).toEqual({ id, revision: 0, name: 'Sam Example', role: 'editor', invitedBy: 'Local owner', expired: false });
  expect(await join('test-sam', ['sam@example.com'], at(1))).toEqual({ id, name: 'Sam Example', role: 'editor', revision: 1 });
  expect(await memberRow(d, id)).toMatchObject({ status: 'active', clerk_user_id: 'test-sam', joined_at: at(1) });
  const h = (await listHistory(d, owner))[0];
  expect([h.summary, h.memberName]).toEqual(['Sam Example joined as editor', 'Sam Example']);
});
test('a different address cannot use it', async () => {
  await expect(join('test-pat', ['pat@example.com'], at(1))).rejects.toThrow(/There is no invitation waiting/);
  expect((await memberRow(d, id)).status).toBe('invited');
});
test('an unverified address is never passed in, so it cannot join (verification is filtered in emailsOf)', async () => {
  await expect(join('test-sam', [], at(1))).rejects.toThrow(/There is no invitation waiting/);
});
test('it expires at exactly 14 days', async () => {
  await expect(join('test-sam', ['sam@example.com'], at(14))).rejects.toThrow('This invitation has expired. Ask the owner to send it again.');
  expect((await pendingInvitationFor(d, ['sam@example.com'], at(14)))?.expired).toBe(true);
  await join('test-sam', ['sam@example.com'], new Date(at(14).getTime() - 1));
});
test('it can be used once only', async () => {
  await join('test-sam', ['sam@example.com'], at(1));
  await expect(join('test-sam2', ['sam@example.com'], at(1), 1)).rejects.toThrow(/There is no invitation waiting/);
});
test('a role raised while the page was open: the old Join saves nothing, and the new invitation is offered', async () => {
  await changeRole(d, owner, id, 'owner');
  const before = (await listHistory(d, owner)).length;
  await expect(join('test-sam', ['sam@example.com'], at(1), 0)).rejects.toThrow('This invitation has changed. Here is the current one.');
  expect(await memberRow(d, id)).toMatchObject({ status: 'invited', clerk_user_id: null });
  expect((await listHistory(d, owner)).length).toBe(before);
  expect((await pendingInvitationFor(d, ['sam@example.com'], at(1)))).toMatchObject({ role: 'owner', revision: 1 });
});
test('two addresses, the shown invitation cancelled: Join does not accept the other one', async () => {
  const other = await inviteMember(d, owner, { name: 'Sam Example', email: 'sam.other@example.com', role: 'owner' }, s, NOW);
  await cancelInvitation(d, owner, id, s);
  await expect(join('test-sam', ['sam@example.com', 'sam.other@example.com'], at(1))).rejects.toThrow();
  expect((await memberRow(d, other)).status).toBe('invited');
});
test('an invitation that was valid when Join began but expired while it waited for the lock is refused, and nothing changes', async () => {
  let t = at(13);                                     // the clock is read again under the lock
  const hold = await holdTreeLock(d);                 // a transaction holding `for update` on the tree row
  const historyBefore = (await listHistory(d, owner)).length;
  const joining = acceptInvitation(d, 'test-sam', ['sam@example.com'], shown(), () => t);
  const settled = joining.then(() => 'joined', (e: Error) => e.message);
  await waitUntilBlocked(d);                          // the Join passed its first look and is now queued on the lock
  t = at(14);                                         // the invitation expires while it waits
  await hold.release();
  expect(await settled).toMatch(/expired/);
  expect(await memberRow(d, id)).toMatchObject({ status: 'invited', clerk_user_id: null, revision: 0 });
  expect((await listHistory(d, owner)).length).toBe(historyBefore);
});
test('the same Join with a clock that stays valid does succeed after waiting', async () => {
  const hold = await holdTreeLock(d);
  const joining = acceptInvitation(d, 'test-sam', ['sam@example.com'], shown(), () => at(13));
  await waitUntilBlocked(d);
  await hold.release();
  await expect(joining).resolves.toMatchObject({ id });
});
test('two accounts with the address accepting at once: one membership', async () => {
  const hold = await holdTreeLock(d);                 // both pass their first look, then queue on the lock together
  const both = Promise.allSettled([join('test-a', ['sam@example.com'], at(1)), join('test-b', ['sam@example.com'], at(1))]);
  await waitUntilBlocked(d, 2);
  await hold.release();
  const r = await both;
  expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect((r.find((x) => x.status === 'rejected') as PromiseRejectedResult).reason.message).toBe('This invitation has already been used or cancelled.');
  expect(await d.selectFrom('members').select('id').where('email', '=', 'sam@example.com').where('status', '=', 'active').execute()).toHaveLength(1);
});
test('a cancelled invitation cannot be used', async () => {
  await cancelInvitation(d, owner, id, s);
  await expect(join('test-sam', ['sam@example.com'], at(1), 1)).rejects.toThrow(/There is no invitation waiting/);
});
test('after sending again, the new expiry applies, and only the new revision joins', async () => {
  await resendInvitation(d, owner, id, s, at(13));
  await expect(join('test-sam', ['sam@example.com'], at(20), 0)).rejects.toThrow('This invitation has changed. Here is the current one.');
  await join('test-sam', ['sam@example.com'], at(20), 1);
});
test('someone already a member cannot take a second membership', async () => {
  await addMember(d, { role: 'viewer', userId: 'test-sam' });
  await expect(join('test-sam', ['sam@example.com'], at(1))).rejects.toThrow('You are already a member of this family tree.');
});
