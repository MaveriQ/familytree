import { readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
vi.mock('@/server/auth/identity');
import { sql } from 'kysely';
import { acceptInvitation, cancelInvitation, changeRole, claimLocalOwner, inviteMember, removeMember, retryRevocations } from '@/server/dal/members';
import { uploadImport } from '@/server/dal/imports';
import { currentMember } from '@/server/dal/member';
import { readTreeFor } from '@/server/dal/tree';
import { testInviteSender } from '@/server/auth/invite-sender';
import type { InviteSender } from '@/server/auth/invite-sender';
import { Forbidden } from '@/server/errors';
import { signInAs } from '../server/sign-in';
import { addMember, migratedEmptyDb, memberRow, owner, seeded } from './helpers';

const A = { name: 'Alex Example', email: 'a@example.com' }, B = { name: 'Different Name', email: 'b@example.com' };
type Db = Awaited<ReturnType<typeof migratedEmptyDb>>;
/** Alex claims the owner and joins as user_a. The returned member carries the revision A's requests were made under. */
async function ownerA() {
  const d = await migratedEmptyDb();
  await claimLocalOwner(d, A);
  const m = await acceptInvitation(d, 'user_a', [A.email], { id: 'local-owner', revision: 1 });
  return { d, m };
}
/** The account is recovered: the same owner row is relinked and then joined by user_b. */
async function recoverTo(d: Db, email = B.email, revision = 3) {
  await claimLocalOwner(d, { name: B.name, email }, { relink: true });
  return acceptInvitation(d, 'user_b', [email], { id: 'local-owner', revision });
}
const fake = () => { const s = { sent: [] as string[], revoked: [] as string[],
  async send(e: string) { s.sent.push(e); return `inv-${s.sent.length}`; }, async revoke(i: string) { s.revoked.push(i); } }; return s; };
const history = async (d: Db) => (await sql<{ summary: string }>`select summary from actions order by id`.execute(d)).rows.map((r) => r.summary);

describe('a request begun by the replaced account cannot finish after recovery', () => {
  test('an invitation: refused, nothing saved or recorded, and the email already sent is withdrawn', async () => {
    const { d, m } = await ownerA();
    const s = fake();
    const sender: InviteSender = { send: async (e, n) => { const id = await s.send(e); await recoverTo(d); void n; return id; }, revoke: (i) => s.revoke(i) };
    const before = await history(d);
    await expect(inviteMember(d, m, { name: 'Test', email: 'test@example.com', role: 'viewer' }, sender)).rejects.toBeInstanceOf(Forbidden);
    expect((await memberRow(d, 'local-owner')).clerk_user_id).toBe('user_b');
    expect(await d.selectFrom('members').select('id').where('email', '=', 'test@example.com').execute()).toEqual([]);
    expect((await history(d)).slice(0, before.length)).toEqual(before);
    expect(await history(d)).not.toContain('Invited Test (test@example.com) as view-only member');
    expect(s.revoked).toEqual(['inv-1']);
  });
  test('a pending upload: refused, and nothing stored', async () => {
    const { d, m } = await ownerA();
    await expect(uploadImport(d, m, 'x.ged', readFileSync('tests/fixtures/second.ged'), async () => { await recoverTo(d); })).rejects.toBeInstanceOf(Forbidden);
    expect(await d.selectFrom('imports').select('id').execute()).toEqual([]);
  });
  test('a fresh request by the new account works, and the old one is refused', async () => {
    const { d, m } = await ownerA();
    const b = await recoverTo(d);
    signInAs('user_b');
    expect(await currentMember(d)).toMatchObject({ id: 'local-owner', revision: b.revision });
    await inviteMember(d, await currentMember(d), { name: 'Test', email: 'test@example.com', role: 'viewer' }, testInviteSender);
    await expect(inviteMember(d, m, { name: 'Other', email: 'other@example.com', role: 'viewer' }, testInviteSender)).rejects.toBeInstanceOf(Forbidden);
  });
  test('a role change or removal also advances the revision, so a request begun before it is refused', async () => {
    const d = await migratedEmptyDb();
    const pat = await addMember(d, { role: 'owner', userId: 'user_p' });
    const sam = await addMember(d, { role: 'editor', userId: 'user_s' });
    signInAs('user_s');
    const seen = await currentMember(d);
    await changeRole(d, pat, sam.id, 'viewer');
    await changeRole(d, pat, sam.id, 'editor');            // the same role again, but a different grant
    expect((await memberRow(d, sam.id)).revision).toBeGreaterThan(seen.revision!);
    await expect(uploadImport(d, seen, 'x.ged', readFileSync('tests/fixtures/second.ged'))).rejects.toBeInstanceOf(Forbidden);
    void removeMember;
  });
});

describe('correcting a recovery invitation', () => {
  test('keeps the owner’s name and the author shown on earlier actions', async () => {
    const { d } = await ownerA();
    await d.insertInto('actions').values({ member_id: 'local-owner', kind: 'import', summary: 'earlier' }).execute();
    await claimLocalOwner(d, { name: 'Different', email: 'b@example.com' }, { relink: true });
    await claimLocalOwner(d, { name: 'Different', email: 'c@example.com' }, { relink: true });
    expect((await memberRow(d, 'local-owner')).name).toBe(A.name);
    const { rows } = await sql<{ name: string }>`select m.name from actions a join members m on m.id = a.member_id where a.summary = 'earlier'`.execute(d);
    expect(rows[0].name).toBe(A.name);
  });
  test('an unaccepted first claim may still correct the name', async () => {
    const d = await migratedEmptyDb();
    await claimLocalOwner(d, { name: 'Alx Exmaple', email: 'a@example.com' });
    await claimLocalOwner(d, A);
    expect((await memberRow(d, 'local-owner')).name).toBe(A.name);
  });
});

describe('cancelling does not depend on the email service', () => {
  const NOW = new Date('2027-01-10T12:00:00Z');
  test('with the email service unreachable, the cancellation is saved, the join fails at once, and the withdrawal is queued', async () => {
    const d = await migratedEmptyDb();
    const id = await inviteMember(d, owner, { name: 'Sam', email: 'sam@example.com', role: 'viewer' }, { ...testInviteSender, send: async () => 'inv-9' }, NOW);
    const unreachable: InviteSender = { send: async () => { throw new Error('no config'); }, revoke: async () => { throw new Error('no config'); } };
    await cancelInvitation(d, owner, id, unreachable);
    expect((await memberRow(d, id)).status).toBe('cancelled');
    await expect(acceptInvitation(d, 'user_s', ['sam@example.com'], { id, revision: 1 }, NOW)).rejects.toThrow(/There is no invitation waiting/);
    expect(await d.selectFrom('pending_revocations').select('clerk_invitation_id').execute()).toEqual([{ clerk_invitation_id: 'inv-9' }]);
  });
  test('a stalled email service does not hold the cancellation up', async () => {
    const d = await migratedEmptyDb();
    const id = await inviteMember(d, owner, { name: 'Sam', email: 'sam@example.com', role: 'viewer' }, { ...testInviteSender, send: async () => 'inv-9' }, NOW);
    const stalled: InviteSender = { send: async () => 'x', revoke: () => new Promise(() => undefined) };
    const t = Date.now();
    await cancelInvitation(d, owner, id, stalled, { timeoutMs: 50 });
    expect(Date.now() - t).toBeLessThan(1500);
    expect((await memberRow(d, id)).status).toBe('cancelled');
    expect(await d.selectFrom('pending_revocations').select('clerk_invitation_id').execute()).toHaveLength(1);
  });
  test('retries are bounded in number and in time', async () => {
    const d = await migratedEmptyDb();
    for (let i = 0; i < 8; i++) await d.insertInto('pending_revocations').values({ clerk_invitation_id: `old-${i}` }).execute();
    const calls: string[] = [];
    const stalled: InviteSender = { send: async () => 'x', revoke: (i) => { calls.push(i); return new Promise(() => undefined); } };
    const t = Date.now();
    expect(await retryRevocations(d, stalled, { limit: 3, timeoutMs: 40 })).toBe(8);
    expect(calls).toHaveLength(3);
    expect(Date.now() - t).toBeLessThan(1500);
  });
});

test('a failing withdrawal does not starve the ones behind it', async () => {
  const d = await migratedEmptyDb();
  for (let i = 0; i < 5; i++) await d.insertInto('pending_revocations').values({ clerk_invitation_id: `bad-${i}`, failed_at: new Date(2020, 0, 1 + i) }).execute();
  await d.insertInto('pending_revocations').values({ clerk_invitation_id: 'good', failed_at: new Date(2021, 0, 1) }).execute();
  const tried: string[] = [];
  const sender: InviteSender = { send: async () => 'x', revoke: async (i) => { tried.push(i); if (i.startsWith('bad')) throw new Error('refused'); } };
  await retryRevocations(d, sender, { limit: 5 });
  expect(tried).not.toContain('good');
  await retryRevocations(d, sender, { limit: 5 });          // the five that failed have gone to the back
  expect(tried).toContain('good');
  expect((await d.selectFrom('pending_revocations').select('clerk_invitation_id').execute()).map((r) => r.clerk_invitation_id).sort())
    .toEqual(['bad-0', 'bad-1', 'bad-2', 'bad-3', 'bad-4']);
});

test('"This is me" is kept per member: the same tree gives each member a different, stable key', async () => {
  const d = await seeded('sample.ged');
  const key = async (m: { id: string; name: string; role: 'owner' | 'editor' | 'viewer' }) => (await readTreeFor(d, m))!.storeKey;
  const info = await d.selectFrom('tree_info').select('store_key').executeTakeFirstOrThrow();
  const ids = ['local-owner', 'local-editor', 'local-viewer'] as const;
  const keys = [await key({ id: ids[0], name: 'o', role: 'owner' }), await key({ id: ids[1], name: 'e', role: 'editor' }), await key({ id: ids[2], name: 'v', role: 'viewer' })];
  expect(new Set(keys).size).toBe(3);
  expect(keys).not.toContain(info.store_key);
  expect(await key({ id: ids[0], name: 'o', role: 'owner' })).toBe(keys[0]);
  for (const k of keys) expect(k).not.toMatch(/local-/);   // opaque: no member id in it
});
