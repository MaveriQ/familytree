import { beforeEach, describe, expect, test, vi } from 'vitest';
vi.mock('@/server/auth/identity');
import { sql } from 'kysely';
import { cancelInvitation, changeRole, inviteMember, listMembers, removeMember, resendInvitation, retryRevocations } from '@/server/dal/members';
import { currentMember } from '@/server/dal/member';
import { signInAs } from '../server/sign-in';
import { listHistory } from '@/server/dal/history';
import { AccessError, Forbidden } from '@/server/errors';
import type { InviteSender } from '@/server/auth/invite-sender';
import { addMember, barrier, deferred, editor, freshDb, memberRow, owner, viewer } from './helpers';

const fake = () => { const s = { sent: [] as string[], revoked: [] as string[], fail: false,
  async send(email: string) { if (s.fail) throw new Error('mail down'); s.sent.push(email); return `test-inv-${s.sent.length}`; },
  async revoke(id: string) { s.revoked.push(id); } }; return s satisfies InviteSender & object; };
const NOW = new Date('2027-01-10T12:00:00Z');
const DAY = 86_400_000;
let d: Awaited<ReturnType<typeof freshDb>>; let s: ReturnType<typeof fake>;
beforeEach(async () => { d = await freshDb(); s = fake(); });
const actionCount = async () => (await sql<{ n: number }>`select count(*)::int n from actions`.execute(d)).rows[0].n;

describe('invite', () => {
  test('makes a waiting invitation for 14 days, emailed once, recorded once', async () => {
    const id = await inviteMember(d, owner, { name: ' Sam Example ', email: ' Sam@Example.COM ', role: 'editor' }, s, NOW);
    expect(await memberRow(d, id)).toMatchObject({ name: 'Sam Example', email: 'sam@example.com', role: 'editor', status: 'invited',
      clerk_user_id: null, clerk_invitation_id: 'test-inv-1', invited_by: 'local-owner', expires_at: new Date(NOW.getTime() + 14 * DAY) });
    expect(s.sent).toEqual(['sam@example.com']);
    expect((await listHistory(d, owner))[0].summary).toBe('Invited Sam Example (sam@example.com) as editor');
  });
  test('only the owner may invite', async () => {
    for (const m of [editor, viewer]) await expect(inviteMember(d, m, { name: 'A', email: 'a@example.com', role: 'viewer' }, s, NOW)).rejects.toBeInstanceOf(Forbidden);
    expect(s.sent).toEqual([]);
  });
  test.each([
    [{ name: '', email: 'a@example.com' }, 'Enter their name.'],
    [{ name: 'A', email: 'not an email' }, 'Enter a valid email address.'],
    [{ name: 'A', email: 'editor@example.com' }, 'editor@example.com is already a member.'],
  ])('refuses %o with "%s", and sends nothing', async (v, message) => {
    const before = await actionCount();
    await expect(inviteMember(d, owner, { ...v, role: 'viewer' }, s, NOW)).rejects.toThrow(new AccessError(message));
    expect(s.sent).toEqual([]);
    expect(await actionCount()).toBe(before);
  });
  test('an address already invited, in other capitals, is refused', async () => {
    await inviteMember(d, owner, { name: 'Sam', email: 'sam@example.com', role: 'viewer' }, s, NOW);
    await expect(inviteMember(d, owner, { name: 'Sam', email: 'SAM@example.com', role: 'editor' }, s, NOW))
      .rejects.toThrow('sam@example.com has already been invited. You can send the invitation again from the list.');
  });
  test('when the email cannot be sent, nothing is saved', async () => {
    s.fail = true;
    const before = await actionCount();
    await expect(inviteMember(d, owner, { name: 'Sam', email: 'sam@example.com', role: 'viewer' }, s, NOW)).rejects.toThrow('mail down');
    expect(await actionCount()).toBe(before);
    expect(await d.selectFrom('members').select('id').where('email', '=', 'sam@example.com').execute()).toEqual([]);
  });
  test('two invitations to one address at the same moment: one is saved, the other email is revoked', async () => {
    const r = await Promise.allSettled([1, 2].map(() => inviteMember(d, owner, { name: 'Sam', email: 'sam@example.com', role: 'viewer' }, s, NOW)));
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(s.sent).toHaveLength(2);
    expect(s.revoked).toHaveLength(1);
  });
  test('someone removed can be invited again, as a new row', async () => {
    const old = await addMember(d, { role: 'editor', email: 'sam@example.com', status: 'removed' });
    const id = await inviteMember(d, owner, { name: 'Sam', email: 'sam@example.com', role: 'viewer' }, s, NOW);
    expect(id).not.toBe(old.id);
  });
});
describe('send again and cancel', () => {
  test('sending again gives a fresh 14 days and revokes the old email', async () => {
    const id = await inviteMember(d, owner, { name: 'Sam', email: 'sam@example.com', role: 'viewer' }, s, NOW);
    const later = new Date(NOW.getTime() + 20 * DAY);
    await resendInvitation(d, owner, id, s, later);
    expect(await memberRow(d, id)).toMatchObject({ clerk_invitation_id: 'test-inv-2', expires_at: new Date(later.getTime() + 14 * DAY), status: 'invited', revision: 1 });
    expect(s.revoked).toEqual(['test-inv-1']);
    expect((await listHistory(d, owner))[0].summary).toBe('Sent the invitation to Sam again');
  });
  test('cancelling ends the invitation and revokes its email; it cannot be sent again', async () => {
    const id = await inviteMember(d, owner, { name: 'Sam', email: 'sam@example.com', role: 'viewer' }, s, NOW);
    await cancelInvitation(d, owner, id, s);
    expect((await memberRow(d, id)).status).toBe('cancelled');
    expect(s.revoked).toEqual(['test-inv-1']);
    expect((await listHistory(d, owner))[0].summary).toBe('Cancelled the invitation to Sam');
    await expect(resendInvitation(d, owner, id, s, NOW)).rejects.toThrow('That invitation is no longer waiting to be accepted.');
  });
  test('two resends that both read the same revision: one wins, and every Clerk invitation but the winner is revoked', async () => {
    const id = await inviteMember(d, owner, { name: 'Sam', email: 'sam@example.com', role: 'viewer' }, s, NOW);
    const meet = barrier(2);                        // both have read revision 0 before either writes
    const r = await Promise.allSettled([resendInvitation(d, owner, id, s, NOW, meet), resendInvitation(d, owner, id, s, NOW, meet)]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(s.sent).toHaveLength(3);                 // the first invite and two resends
    const live = (await memberRow(d, id)).clerk_invitation_id!;
    expect(['test-inv-1', 'test-inv-2', 'test-inv-3'].filter((x) => !s.revoked.includes(x))).toEqual([live]);
    expect((await memberRow(d, id)).revision).toBe(1);
  });
  test('a resend that commits first, then a cancel: the invitation ends cancelled, and every issued invitation is revoked', async () => {
    const id = await inviteMember(d, owner, { name: 'Sam', email: 'sam@example.com', role: 'viewer' }, s, NOW);
    await resendInvitation(d, owner, id, s, NOW);
    await cancelInvitation(d, owner, id, s);        // must succeed: nothing may be left usable
    expect((await memberRow(d, id)).status).toBe('cancelled');
    expect([...s.revoked].sort()).toEqual(['test-inv-1', 'test-inv-2']);
  });
  test('a cancel that commits first, then a resend that had already read the old revision: the resend fails and revokes what it sent', async () => {
    const id = await inviteMember(d, owner, { name: 'Sam', email: 'sam@example.com', role: 'viewer' }, s, NOW);
    const gate = deferred(), reached = deferred();
    const resend = resendInvitation(d, owner, id, s, NOW, async () => { reached.resolve(); await gate.promise; });   // has read revision 0, is paused before sending
    await reached.promise;
    await cancelInvitation(d, owner, id, s);        // must succeed
    gate.resolve();
    await expect(resend).rejects.toThrow(/no longer waiting to be accepted|just changed/);
    expect((await memberRow(d, id)).status).toBe('cancelled');
    expect([...s.revoked].sort()).toEqual(['test-inv-1', 'test-inv-2']);    // the original, and the resend's new one
  });
  test('a revocation that fails is remembered and retried', async () => {
    const id = await inviteMember(d, owner, { name: 'Sam', email: 'sam@example.com', role: 'viewer' }, s, NOW);
    const down = { ...s, revoke: async () => { throw new Error('ECONNRESET'); } };
    await cancelInvitation(d, owner, id, down);
    expect(await d.selectFrom('pending_revocations').select('clerk_invitation_id').execute()).toEqual([{ clerk_invitation_id: 'test-inv-1' }]);
    expect(await retryRevocations(d, s)).toBe(0);
    expect(s.revoked).toEqual(['test-inv-1']);
    expect(await d.selectFrom('pending_revocations').selectAll().execute()).toEqual([]);
  });
});
test('the list shows expired invitations as expired and hides the retired stand-ins', async () => {
  await addMember(d, { role: 'viewer', status: 'invited', email: 'late@example.com', expiresAt: new Date(NOW.getTime() - 1) });
  const rows = await listMembers(d, owner, NOW);
  expect(rows.find((r) => r.email === 'late@example.com')?.status).toBe('expired');
  expect(rows.find((r) => r.id === 'local-owner')?.isYou).toBe(true);
  await expect(listMembers(d, editor, NOW)).rejects.toBeInstanceOf(Forbidden);
});

describe('roles and removal', () => {
  test('the owner changes a role; it is saved and recorded', async () => {
    const sam = await addMember(d, { role: 'editor', name: 'Sam Example' });
    await changeRole(d, owner, sam.id, 'viewer');
    expect((await memberRow(d, sam.id)).role).toBe('viewer');
    expect((await listHistory(d, owner))[0].summary).toBe('Changed Sam Example from editor to view-only member');
  });
  test('the same role again records nothing', async () => {
    const sam = await addMember(d, { role: 'editor' });
    const before = await actionCount();
    await changeRole(d, owner, sam.id, 'editor');
    expect(await actionCount()).toBe(before);
  });
  test('editors and viewers can do neither', async () => {
    const sam = await addMember(d, { role: 'viewer' });
    for (const m of [editor, viewer]) {
      await expect(changeRole(d, m, sam.id, 'owner')).rejects.toBeInstanceOf(Forbidden);
      await expect(removeMember(d, m, sam.id)).rejects.toBeInstanceOf(Forbidden);
    }
    expect(await memberRow(d, sam.id)).toMatchObject({ role: 'viewer', status: 'active' });
  });
  test('a removed member loses access on their next request', async () => {
    const sam = await addMember(d, { role: 'editor', name: 'Sam Example' });
    signInAs(sam.userId);
    await currentMember(d);
    await removeMember(d, owner, sam.id);
    expect(await memberRow(d, sam.id)).toMatchObject({ status: 'removed', clerk_user_id: sam.userId });
    await expect(currentMember(d)).rejects.toThrow("You don't have access to this family tree.");
    expect((await listHistory(d, owner))[0].summary).toBe('Removed Sam Example');
  });
  test('the only owner can neither demote nor remove themselves', async () => {
    await expect(changeRole(d, owner, owner.id, 'editor')).rejects.toThrow('There must always be at least one owner. Make someone else an owner first.');
    await expect(removeMember(d, owner, owner.id)).rejects.toThrow('There must always be at least one owner. Make someone else an owner first.');
    expect(await memberRow(d, owner.id)).toMatchObject({ role: 'owner', status: 'active' });
  });
  test('with a second owner, an owner may step down', async () => {
    const pat = await addMember(d, { role: 'owner' });
    await changeRole(d, pat, owner.id, 'editor');
    expect((await memberRow(d, owner.id)).role).toBe('editor');
  });
  test('an owner who cannot sign in does not count', async () => {
    await addMember(d, { role: 'owner', status: 'invited' });
    await expect(removeMember(d, owner, owner.id)).rejects.toThrow(/at least one owner/);
  });
  test('two owners demoting each other at once: exactly one succeeds, one owner remains', async () => {
    const pat = await addMember(d, { role: 'owner' });
    const r = await Promise.allSettled([changeRole(d, owner, pat.id, 'editor'), changeRole(d, pat, owner.id, 'editor')]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const owners = await d.selectFrom('members').select('id').where('role', '=', 'owner').where('status', '=', 'active').execute();
    expect(owners).toHaveLength(1);
  });
  test('an owner demoted a moment ago cannot use the owner role they had', async () => {
    const pat = await addMember(d, { role: 'owner' });
    const sam = await addMember(d, { role: 'viewer' });
    await changeRole(d, owner, pat.id, 'editor');
    await expect(changeRole(d, pat, sam.id, 'owner')).rejects.toBeInstanceOf(Forbidden);   // pat's object still says owner
  });
  test('changing the role of a waiting invitation advances its revision', async () => {
    const id = await addMember(d, { role: 'viewer', status: 'invited', email: 'new@example.com' }).then((m) => m.id);
    await changeRole(d, owner, id, 'editor');
    expect(await memberRow(d, id)).toMatchObject({ role: 'editor', revision: 1 });
  });
  test('cancelled or removed rows cannot be changed', async () => {
    const gone = await addMember(d, { role: 'viewer', status: 'removed' });
    await expect(changeRole(d, owner, gone.id, 'editor')).rejects.toThrow('They are no longer a member.');
    await expect(removeMember(d, owner, gone.id)).rejects.toThrow('They are no longer a member.');
  });
});
