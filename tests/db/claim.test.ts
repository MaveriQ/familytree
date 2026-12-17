import { expect, test } from 'vitest';
import { sql } from 'kysely';
import { acceptInvitation, changeRole, claimLocalOwner, pendingInvitationFor } from '@/server/dal/members';
import { addMember, migratedEmptyDb, memberRow } from './helpers';

const NOW = new Date('2027-01-10T12:00:00Z');
const DAY = 86_400_000;
const later = (days: number) => new Date(NOW.getTime() + days * DAY);
type Db = Awaited<ReturnType<typeof migratedEmptyDb>>;
const claim = (d: Db, email: string, opts: { relink?: true; now?: Date } = {}) =>
  claimLocalOwner(d, { name: 'Alex Example', email }, { now: NOW, ...opts });
const join = (d: Db, userId: string, email: string, when = NOW, revision = 1) =>
  acceptInvitation(d, userId, [email], { id: 'local-owner', revision }, when);   // revision 1 after the first claim, 2 after a correction, 3 after a relink

test('the unclaimed local owner becomes a waiting owner invitation with no inviter, then the claimant joins as owner', async () => {
  const d = await migratedEmptyDb();
  expect(await claim(d, 'Alex@Example.com')).toBe('claimed');
  expect(await memberRow(d, 'local-owner')).toMatchObject({ name: 'Alex Example', email: 'alex@example.com', role: 'owner', status: 'invited', invited_by: null, revision: 1 });
  expect(await pendingInvitationFor(d, ['alex@example.com'], NOW)).toMatchObject({ invitedBy: null, role: 'owner' });
  expect(await join(d, 'user_alex', 'alex@example.com')).toEqual({ id: 'local-owner', name: 'Alex Example', role: 'owner', revision: 2 });
});
test('the first claim moves local-owner from active to invited, and until it is accepted it is not an active owner', async () => {
  const d = await migratedEmptyDb();
  expect(await memberRow(d, 'local-owner')).toMatchObject({ status: 'active', role: 'owner', clerk_user_id: null });
  await claim(d, 'alex@example.com');
  expect(await memberRow(d, 'local-owner')).toMatchObject({ status: 'invited', role: 'owner', clerk_user_id: null, invited_by: null, joined_at: null, previous_clerk_user_id: null });
  const owners = await d.selectFrom('members').select('id').where('role', '=', 'owner').where('status', '=', 'active').execute();
  expect(owners).toEqual([]);                                    // nobody can currently act as an owner in the web app
  const ch = await d.selectFrom('changes').select(['before', 'after']).where('table_name', '=', 'members').execute();
  expect(ch).toHaveLength(1);
  expect([ch[0].before!.status, ch[0].after!.status]).toEqual(['active', 'invited']);
});
test('a mistyped address is corrected by running it again; the old address stops working', async () => {
  const d = await migratedEmptyDb();
  await claim(d, 'alex@exmaple.com');
  expect(await claim(d, 'alex@example.com')).toBe('corrected');
  expect(await memberRow(d, 'local-owner')).toMatchObject({ email: 'alex@example.com', status: 'invited', revision: 2 });
  await expect(acceptInvitation(d, 'user_typo', ['alex@exmaple.com'], { id: 'local-owner', revision: 2 }, NOW)).rejects.toThrow(/There is no invitation waiting/);
  await acceptInvitation(d, 'user_alex', ['alex@example.com'], { id: 'local-owner', revision: 2 }, NOW);
});
test('a claim that expired can be renewed for another 14 days', async () => {
  const d = await migratedEmptyDb();
  await claim(d, 'alex@example.com');
  await expect(join(d, 'user_alex', 'alex@example.com', later(15))).rejects.toThrow(/expired/);
  expect(await claim(d, 'alex@example.com', { now: later(15) })).toBe('corrected');
  await acceptInvitation(d, 'user_alex', ['alex@example.com'], { id: 'local-owner', revision: 2 }, later(16));
});
test('the correction is recorded in history', async () => {
  const d = await migratedEmptyDb();
  await claim(d, 'alex@exmaple.com'); await claim(d, 'alex@example.com');
  const { rows } = await sql<{ summary: string }>`select summary from actions order by id desc limit 1`.execute(d);
  expect(rows[0].summary).toBe('The owner invitation was changed to Alex Example (alex@example.com)');
});
test('the first claim is recorded in history', async () => {
  const d = await migratedEmptyDb();
  await claim(d, 'alex@example.com');
  const { rows } = await sql<{ summary: string }>`select summary from actions order by id desc limit 1`.execute(d);
  expect(rows[0].summary).toBe('The first owner was set up: Alex Example (alex@example.com)');
});
test('the claim works although the owner row is not an active member (it does not go through the web rule)', async () => {
  const d = await migratedEmptyDb();
  await claim(d, 'alex@exmaple.com');
  expect((await memberRow(d, 'local-owner')).status).toBe('invited');
  await expect(claim(d, 'alex@example.com')).resolves.toBe('corrected');   // this is the case the web rule would refuse
});
test('a Members-page invitation to an owner can never be taken over by the command', async () => {
  const d = await migratedEmptyDb();
  await claim(d, 'alex@example.com'); await join(d, 'user_alex', 'alex@example.com');
  const pat = await addMember(d, { role: 'owner', status: 'invited', email: 'pat@example.com' });   // has an inviter
  await expect(claim(d, 'evil@example.com')).rejects.toThrow('The owner has already been claimed. Use the Members page instead.');
  expect(await memberRow(d, pat.id)).toMatchObject({ email: 'pat@example.com' });
});
test('after succession, the new sole owner can be recovered, not only local-owner', async () => {
  const d = await migratedEmptyDb();
  await claim(d, 'alex@example.com'); await join(d, 'user_alex', 'alex@example.com');
  const pat = await addMember(d, { role: 'owner', name: 'Pat Example', email: 'pat@example.com', userId: 'user_pat' });
  await changeRole(d, pat, 'local-owner', 'editor');                       // Alex steps down; Pat is the sole linked owner
  expect(await claim(d, 'pat.new@example.com', { relink: true })).toBe('relinked');
  expect(await memberRow(d, pat.id)).toMatchObject({ email: 'pat.new@example.com', status: 'invited', clerk_user_id: null, previous_clerk_user_id: 'user_pat' });
  expect(await memberRow(d, 'local-owner')).toMatchObject({ role: 'editor', status: 'active' });   // untouched
  const { rows } = await sql<{ summary: string; name: string }>`select a.summary, m.name from actions a join members m on m.id = a.member_id order by a.id desc limit 1`.execute(d);
  expect(rows[0]).toEqual({ summary: "The owner's sign-in was reset for Pat Example (pat.new@example.com). Previous account: user_pat", name: 'Pat Example' });
});
test('a mistyped or expired relink is corrected by running it again, and it keeps the previous account', async () => {
  const d = await migratedEmptyDb();
  await claim(d, 'alex@example.com'); await join(d, 'user_alex', 'alex@example.com');
  await claim(d, 'alex.new@exmaple.com', { relink: true });                  // typo
  expect(await claim(d, 'alex.new@example.com', { relink: true })).toBe('corrected');   // relink flag not needed, and harmless
  expect(await memberRow(d, 'local-owner')).toMatchObject({ email: 'alex.new@example.com', previous_clerk_user_id: 'user_alex', status: 'invited' });
  await expect(join(d, 'user_new', 'alex.new@example.com', later(15), 4)).rejects.toThrow(/expired/);
  expect(await claim(d, 'alex.new@example.com', { now: later(15) })).toBe('corrected');
  await join(d, 'user_new', 'alex.new@example.com', later(16), 5);
});
test('while two or more owners are linked, relink refuses and changes nothing', async () => {
  const d = await migratedEmptyDb();
  await claim(d, 'alex@example.com'); await join(d, 'user_alex', 'alex@example.com');
  await addMember(d, { role: 'owner', userId: 'user_pat' });
  const before = (await sql<{ n: number }>`select count(*)::int n from actions`.execute(d)).rows[0].n;
  await expect(claim(d, 'x@example.com', { relink: true })).rejects.toThrow('The owner has already been claimed. Use the Members page instead.');
  expect((await sql<{ n: number }>`select count(*)::int n from actions`.execute(d)).rows[0].n).toBe(before);
});
test('once accepted it refuses, and the owner is not reassigned', async () => {
  const d = await migratedEmptyDb();
  await claim(d, 'alex@example.com');
  await join(d, 'user_alex', 'alex@example.com');
  await expect(claim(d, 'other@example.com')).rejects.toThrow('The owner has already been claimed. Use the Members page instead.');
  expect(await memberRow(d, 'local-owner')).toMatchObject({ email: 'alex@example.com', status: 'active', clerk_user_id: 'user_alex' });
});
test('relinking resets a lost account, only when there is no other linked owner', async () => {
  const d = await migratedEmptyDb();
  await claim(d, 'alex@example.com');
  await join(d, 'user_alex', 'alex@example.com');
  expect(await claim(d, 'alex.new@example.com', { relink: true })).toBe('relinked');
  expect(await memberRow(d, 'local-owner')).toMatchObject({ email: 'alex.new@example.com', status: 'invited', clerk_user_id: null });
  await join(d, 'user_new', 'alex.new@example.com', NOW, 3);   // claim = 1, accepted = 2, relinked = 3
});
test('relinking refuses while another linked owner exists', async () => {
  const d = await migratedEmptyDb();
  await claim(d, 'alex@example.com');
  await join(d, 'user_alex', 'alex@example.com');
  await addMember(d, { role: 'owner' });
  await expect(claim(d, 'x@example.com', { relink: true })).rejects.toThrow('The owner has already been claimed. Use the Members page instead.');
});
test('bad names and addresses are refused before anything changes', async () => {
  const d = await migratedEmptyDb();
  await expect(claimLocalOwner(d, { name: ' ', email: 'a@example.com' }, { now: NOW })).rejects.toThrow('Enter their name.');
  await expect(claimLocalOwner(d, { name: 'A', email: 'nope' }, { now: NOW })).rejects.toThrow('Enter a valid email address.');
  expect(await memberRow(d, 'local-owner')).toMatchObject({ status: 'active', email: null });
});
test('past actions by the local owner now show the claimant’s name', async () => {
  const d = await migratedEmptyDb();
  await d.insertInto('actions').values({ member_id: 'local-owner', kind: 'import', summary: 'old' }).execute();
  await claim(d, 'alex@example.com');
  const { rows } = await sql<{ name: string }>`select m.name from actions a join members m on m.id = a.member_id order by a.id limit 1`.execute(d);
  expect(rows[0].name).toBe('Alex Example');
});
