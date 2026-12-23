import { beforeEach, expect, test } from 'vitest';
import { acceptInvitation, inviteMember, resendInvitation } from '@/server/dal/members';
import type { InviteSender } from '@/server/auth/invite-sender';
import { withAction } from '@/server/dal/action';
import { memberRow, owner, seeded } from './helpers';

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
