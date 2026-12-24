import { randomUUID } from 'node:crypto';
import type { Kysely } from 'kysely';
import type { Database, MemberStatus } from '@/db/schema';
import type { InviteSender } from '../auth/invite-sender';
import { roleWord, type Member, type Role } from '../access';
import { AccessError } from '../errors';
import { withAction, type Tx } from './action';
import { withOperatorAction } from './operator';
import { assertCan } from './tree';

export const INVITE_DAYS = 14;
const DAY = 86_400_000;
const GONE = 'That invitation is no longer waiting to be accepted.';

export interface Invite { name: string; email: string; role: Role; person?: string }
export interface MemberRow {
  id: string; name: string; email: string | null; role: Role; status: MemberStatus | 'expired';
  expiresAt: Date | null; joinedAt: Date | null; revision: number; isYou: boolean; canSignIn: boolean;
}

export function normaliseEmail(raw: string): string | null {
  const e = raw.trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e : null;
}
export { roleWord };

type Q = Kysely<Database> | Tx;

/** The person an invitation names must be in the tree now. */
export async function assertInTree(q: Q, person: string | undefined): Promise<void> {
  if (person === undefined) return;
  const row = await q.selectFrom('people').select('id').where('id', '=', person).where('deleted_at', 'is', null).executeTakeFirst();
  if (!row) throw new AccessError('That person is no longer in the tree. Pick them again.');
}

/** An address may belong to one open invitation or membership at a time. */
async function assertEmailFree(q: Q, email: string): Promise<void> {
  const row = await q.selectFrom('members').select('status').where(({ eb, fn }) => eb(fn('lower', ['email']), '=', email)).where('status', 'in', ['invited', 'active']).executeTakeFirst();
  if (row?.status === 'active') throw new AccessError(`${email} is already a member.`);
  if (row) throw new AccessError(`${email} has already been invited. You can send the invitation again from the list.`);
}

/** Withdraws a Clerk invitation. A failure is remembered, never thrown, so the change that caused it still stands. */
const REVOKE_MS = 2000;
/** Rejects if the email service takes longer than this: a stalled service must never hold up the owner. */
function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('The email service did not answer in time.')), ms); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
async function revokeOrRemember(d: Kysely<Database>, sender: InviteSender, invitationId: string | null, timeoutMs = REVOKE_MS): Promise<void> {
  if (!invitationId) return;
  try { await within(sender.revoke(invitationId), timeoutMs); }
  catch {
    try { await d.insertInto('pending_revocations').values({ clerk_invitation_id: invitationId }).onConflict((oc) => oc.doNothing()).execute(); }
    catch { /* the database is unreachable too: the original problem is the one to report */ }
  }
}

/** Tries every remembered revocation again. Returns how many are still left. */
export async function retryRevocations(d: Kysely<Database>, sender: InviteSender, opts: { limit?: number; timeoutMs?: number } = {}): Promise<number> {
  const { limit = 5, timeoutMs = REVOKE_MS } = opts;   // a few at a time, each given limited time
  for (const r of await d.selectFrom('pending_revocations').select('clerk_invitation_id').orderBy('failed_at').limit(limit).execute()) {
    try { await within(sender.revoke(r.clerk_invitation_id), timeoutMs); await d.deleteFrom('pending_revocations').where('clerk_invitation_id', '=', r.clerk_invitation_id).execute(); }
    catch {
      // Still failing: send it to the back of the line, so one that never succeeds cannot keep the others from being tried.
      await d.updateTable('pending_revocations').set({ failed_at: new Date() }).where('clerk_invitation_id', '=', r.clerk_invitation_id).execute().catch(() => undefined);
    }
  }
  return Number((await d.selectFrom('pending_revocations').select(({ fn }) => fn.countAll().as('n')).executeTakeFirstOrThrow()).n);
}

export async function listMembers(d: Kysely<Database>, member: Member, now = new Date()): Promise<MemberRow[]> {
  assertCan(member, 'members');
  const rows = await d.selectFrom('members').selectAll().execute();
  const rank = (s: string) => (s === 'active' ? 0 : s === 'invited' || s === 'expired' ? 1 : 2);
  return rows
    .filter((r) => r.status === 'active' || r.email !== null)   // the retired stand-ins have no address and are not shown
    .map((r): MemberRow => ({
      id: r.id, name: r.name, email: r.email ?? null, role: r.role,
      status: r.status === 'invited' && r.expires_at && r.expires_at <= now ? 'expired' : (r.status ?? 'active'),
      expiresAt: r.expires_at ?? null, joinedAt: r.joined_at ?? null, revision: r.revision ?? 0,
      isYou: r.id === member.id, canSignIn: r.status === 'active' && !!r.clerk_user_id,
    }))
    .sort((a, b) => rank(a.status) - rank(b.status) || a.name.localeCompare(b.name));
}

function checked(invite: Invite): { name: string; email: string } {
  const name = invite.name.trim();
  if (name.length < 1 || name.length > 100) throw new AccessError('Enter their name.');
  const email = normaliseEmail(invite.email);
  if (!email) throw new AccessError('Enter a valid email address.');
  return { name, email };
}

export async function inviteMember(d: Kysely<Database>, member: Member, invite: Invite, sender: InviteSender, now = new Date()): Promise<string> {
  assertCan(member, 'members');
  const { name, email } = checked(invite);
  await retryRevocations(d, sender);
  await assertEmailFree(d, email);
  await assertInTree(d, invite.person);
  const invitationId = await sender.send(email, INVITE_DAYS);
  const id = `m_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  try {
    await withAction(d, member, { kind: 'access', summary: `Invited ${name} (${email}) as ${roleWord(invite.role)}` }, async (tx) => {
      await tx.insertInto('members').values({
        id, name, email, role: invite.role, status: 'invited', clerk_invitation_id: invitationId,
        home_person: invite.person ?? null, invited_by: member.id, invited_at: now, expires_at: new Date(now.getTime() + INVITE_DAYS * DAY),
      }).execute();
    }, { check: async (tx) => { await assertEmailFree(tx, email); await assertInTree(tx, invite.person); } });
  } catch (e) {
    await revokeOrRemember(d, sender, invitationId);   // the email went out but nothing was saved
    throw e;
  }
  return id;
}

export async function resendInvitation(
  d: Kysely<Database>, member: Member, id: string, sender: InviteSender, now = new Date(), afterRead?: () => Promise<void>,
): Promise<string> {
  assertCan(member, 'members');
  await retryRevocations(d, sender);
  const row = await d.selectFrom('members').select(['name', 'email', 'status', 'revision']).where('id', '=', id).executeTakeFirst();
  if (!row || row.status !== 'invited' || !row.email) throw new AccessError(GONE);
  const seen = row.revision ?? 0;
  await afterRead?.();
  const invitationId = await sender.send(row.email, INVITE_DAYS);
  let old: string | null = null;
  try {
    await withAction(d, member, { kind: 'access', summary: `Sent the invitation to ${row.name} again` }, async (tx) => {
      await tx.updateTable('members').set({
        clerk_invitation_id: invitationId, invited_at: now, expires_at: new Date(now.getTime() + INVITE_DAYS * DAY), revision: seen + 1,
      }).where('id', '=', id).execute();
    }, {
      check: async (tx) => {
        const cur = await tx.selectFrom('members').select(['status', 'revision', 'clerk_invitation_id']).where('id', '=', id).executeTakeFirst();
        if (!cur || cur.status !== 'invited') throw new AccessError(GONE);
        if ((cur.revision ?? 0) !== seen) throw new AccessError('That invitation was just changed. Look at the list again.');
        old = cur.clerk_invitation_id ?? null;
      },
    });
  } catch (e) {
    await revokeOrRemember(d, sender, invitationId);   // the new email must not stay usable
    throw e;
  }
  await revokeOrRemember(d, sender, old);
  return row.email;
}

/**
 * Cancelling is a local decision: it is saved, together with a note to withdraw the email, without waiting for the email service.
 * The withdrawal is then tried once, briefly, and left on the list for a later retry if it does not go through.
 */
export async function cancelInvitation(d: Kysely<Database>, member: Member, id: string, sender: InviteSender, opts: { timeoutMs?: number } = {}): Promise<void> {
  assertCan(member, 'members');
  let name = '', invitationId: string | null = null;
  await withAction(d, member, { kind: 'access', summary: () => `Cancelled the invitation to ${name}` }, async (tx) => {
    await tx.updateTable('members').set((eb) => ({ status: 'cancelled', revision: eb('revision', '+', 1) })).where('id', '=', id).execute();
    if (invitationId) await tx.insertInto('pending_revocations').values({ clerk_invitation_id: invitationId }).onConflict((oc) => oc.doNothing()).execute();
  }, {
    check: async (tx) => {
      const cur = await tx.selectFrom('members').select(['name', 'status', 'clerk_invitation_id']).where('id', '=', id).executeTakeFirst();
      if (!cur || cur.status !== 'invited') throw new AccessError(GONE);
      name = cur.name; invitationId = cur.clerk_invitation_id ?? null;
    },
  });
  if (!invitationId) return;
  try { await within(sender.revoke(invitationId), opts.timeoutMs ?? REVOKE_MS); await d.deleteFrom('pending_revocations').where('clerk_invitation_id', '=', invitationId).execute(); }
  catch { /* stays queued, and is retried later */ }
}

const NO_LONGER = 'They are no longer a member.';
const LAST_OWNER = 'There must always be at least one owner. Make someone else an owner first.';

/** Refuses when `target` is the only active owner who can sign in, and the change takes that away. Runs under the lock. */
async function assertNotLastOwner(tx: Tx, target: { role: Role; status: MemberStatus | undefined; clerk_user_id: string | null | undefined }): Promise<void> {
  if (target.role !== 'owner' || target.status !== 'active' || !target.clerk_user_id) return;
  const n = await tx.selectFrom('members').select(({ fn }) => fn.countAll().as('n'))
    .where('role', '=', 'owner').where('status', '=', 'active').where('clerk_user_id', 'is not', null).executeTakeFirstOrThrow();
  if (Number(n.n) <= 1) throw new AccessError(LAST_OWNER);
}

export async function changeRole(d: Kysely<Database>, member: Member, id: string, role: Role): Promise<string> {
  assertCan(member, 'members');
  let name = '', was: Role = role;
  await withAction(d, member, { kind: 'access', summary: () => `Changed ${name} from ${was} to ${roleWord(role)}` }, async (tx) => {
    if (was === role) return;   // nothing changes, so nothing is recorded
    await tx.updateTable('members').set((eb) => ({ role, revision: eb('revision', '+', 1) })).where('id', '=', id).execute();   // also for an active member: requests begun under the old grant are refused
    await tx.updateTable('change_proposals').set({ status: 'stale', decided_at: new Date() })
      .where('member_id', '=', id).where('status', '=', 'pending').execute();
  }, {
    check: async (tx) => {
      const cur = await tx.selectFrom('members').select(['name', 'role', 'status', 'clerk_user_id']).where('id', '=', id).executeTakeFirst();
      if (!cur || (cur.status !== 'invited' && cur.status !== 'active')) throw new AccessError(NO_LONGER);
      if (cur.role === 'owner' && role !== 'owner') await assertNotLastOwner(tx, cur);
      name = cur.name; was = cur.role;
    },
  });
  return name;
}

export async function removeMember(d: Kysely<Database>, member: Member, id: string): Promise<string> {
  assertCan(member, 'members');
  let name = '';
  await withAction(d, member, { kind: 'access', summary: () => `Removed ${name}` }, async (tx) => {
    await tx.updateTable('members').set((eb) => ({ status: 'removed', removed_at: new Date(), revision: eb('revision', '+', 1) })).where('id', '=', id).execute();
    await tx.updateTable('change_proposals').set({ status: 'stale', decided_at: new Date() })
      .where('member_id', '=', id).where('status', '=', 'pending').execute();
  }, {
    check: async (tx) => {
      const cur = await tx.selectFrom('members').select(['name', 'role', 'status', 'clerk_user_id']).where('id', '=', id).executeTakeFirst();
      if (!cur || cur.status !== 'active') throw new AccessError(NO_LONGER);
      await assertNotLastOwner(tx, cur);
      name = cur.name;
    },
  });
  return name;
}

export interface Waiting { id: string; revision: number; name: string; role: Role; invitedBy: string | null; expired: boolean }
/** The invitation an account was shown, or is about to be shown. `invitedBy` is null for the first-owner claim. */
export class InvitationChanged extends AccessError {
  constructor() { super('This invitation has changed. Here is the current one.'); this.name = 'InvitationChanged'; }
}
const NO_INVITATION = 'There is no invitation waiting for this email address. Ask the owner to invite the address you signed in with.';
const EXPIRED = 'This invitation has expired. Ask the owner to send it again.';
const USED = 'This invitation has already been used or cancelled.';
type Clock = Date | (() => Date);
const readClock = (c: Clock) => (typeof c === 'function' ? c() : c);

/** The waiting invitation for any of these verified addresses: one that has not expired first, then the oldest. */
export async function pendingInvitationFor(d: Kysely<Database>, emails: string[], now: Clock = () => new Date()): Promise<Waiting | null> {
  if (emails.length === 0) return null;
  const at = readClock(now);
  const rows = await d.selectFrom('members as m').leftJoin('members as i', 'i.id', 'm.invited_by')
    .select(['m.id', 'm.revision', 'm.name', 'm.role', 'm.expires_at', 'm.invited_at', 'i.name as inviter'])
    .where('m.status', '=', 'invited').where(({ eb, fn }) => eb(fn('lower', ['m.email']), 'in', emails)).execute();
  const w = rows.map((r) => ({ r, expired: !!r.expires_at && r.expires_at <= at }))
    .sort((a, b) => Number(a.expired) - Number(b.expired) || (a.r.invited_at?.getTime() ?? 0) - (b.r.invited_at?.getTime() ?? 0))[0];
  return w ? { id: w.r.id, revision: w.r.revision ?? 0, name: w.r.name, role: w.r.role, invitedBy: w.r.inviter ?? null, expired: w.expired } : null;
}

/**
 * Joins the invitation that was shown (by id and revision), never "whichever matches now". Everything is checked again under the lock:
 * the row, its revision, the verified addresses, the expiry (the clock is read again there) and that the account has no membership yet.
 */
export async function acceptInvitation(
  d: Kysely<Database>, userId: string, emails: string[], shown: { id: string; revision: number }, now: Clock = () => new Date(),
): Promise<Member> {
  const wanted = emails.map((e) => e.trim().toLowerCase());
  const row = await d.selectFrom('members').select(['id', 'name', 'role', 'email', 'status', 'expires_at']).where('id', '=', shown.id).executeTakeFirst();
  if (!row || row.status !== 'invited' || !row.email || !wanted.includes(row.email.toLowerCase())) throw new AccessError(NO_INVITATION);
  if (row.expires_at && row.expires_at <= readClock(now)) throw new AccessError(EXPIRED);
  let joined = { name: row.name, role: row.role, revision: 0 }, joinedAt = new Date();
  await withAction(d, { id: row.id, role: row.role }, { kind: 'access', summary: () => `${joined.name} joined as ${roleWord(joined.role)}` }, async (tx) => {
    await tx.updateTable('members').set((eb) => ({ status: 'active', clerk_user_id: userId, joined_at: joinedAt, revision: eb('revision', '+', 1) })).where('id', '=', row.id).execute();
  }, {
    joining: true,
    check: async (tx) => {
      const cur = await tx.selectFrom('members').select(['name', 'role', 'email', 'status', 'revision', 'expires_at']).where('id', '=', shown.id).executeTakeFirst();
      if (!cur || cur.status !== 'invited') throw new AccessError(USED);
      if ((cur.revision ?? 0) !== shown.revision) throw new InvitationChanged();
      if (!cur.email || !wanted.includes(cur.email.toLowerCase())) throw new AccessError(NO_INVITATION);
      joinedAt = readClock(now);                                   // read again, under the lock
      if (cur.expires_at && cur.expires_at <= joinedAt) throw new AccessError(EXPIRED);
      const mine = await tx.selectFrom('members').select('id').where('clerk_user_id', '=', userId).where('status', '=', 'active').executeTakeFirst();
      if (mine) throw new AccessError('You are already a member of this family tree.');
      joined = { name: cur.name, role: cur.role, revision: (cur.revision ?? 0) + 1 };
    },
  });
  return { id: row.id, name: joined.name, role: joined.role, revision: joined.revision };
}

/**
 * `npm run owner:claim`: hands the built-in owner to a real person, or resets a lost owner account. It runs through `withOperatorAction`,
 * not `withAction`, because the owner row it changes is not an active member. It sends no email, and no page, route or action may import it.
 * Which row and which case are decided under the lock: the first claim, a correction of a claim not yet accepted, or (with `relink`) a reset.
 * A relink keeps the owner's name: it is the same person with a new address.
 */
export async function claimLocalOwner(
  d: Kysely<Database>, who: { name: string; email: string }, opts: { relink?: true; now?: Date } = {},
): Promise<'claimed' | 'corrected' | 'relinked'> {
  const { name, email } = checked({ ...who, role: 'owner' });
  const now = opts.now ?? new Date();
  const TAKEN = 'The owner has already been claimed. Use the Members page instead.';
  return withOperatorAction(d, async (tx) => {
    const cols = ['id', 'name', 'role', 'status', 'clerk_user_id', 'previous_clerk_user_id', 'invited_by', 'joined_at'] as const;
    const linked = await tx.selectFrom('members').select(cols).where('role', '=', 'owner').where('status', '=', 'active').where('clerk_user_id', 'is not', null).execute();
    let target, how: 'claimed' | 'corrected' | 'relinked';
    if (linked.length === 0) {
      const first = await tx.selectFrom('members').select(cols).where('id', '=', 'local-owner').executeTakeFirst();
      if (first && first.role === 'owner' && first.status === 'active' && !first.clerk_user_id && !first.previous_clerk_user_id) { target = first; how = 'claimed'; }
      else {
        const pending = (await tx.selectFrom('members').select(cols).where('role', '=', 'owner').where('status', '=', 'invited')
          .where('clerk_user_id', 'is', null).where('invited_by', 'is', null).execute())
          .filter((r) => r.joined_at === null || r.previous_clerk_user_id !== null);
        if (pending.length !== 1) throw new AccessError(TAKEN);
        target = pending[0]; how = 'corrected';
      }
    } else if (linked.length === 1 && opts.relink) { target = linked[0]; how = 'relinked'; }
    else throw new AccessError(TAKEN);

    const clash = await tx.selectFrom('members').select('status').where(({ eb, fn }) => eb(fn('lower', ['email']), '=', email))
      .where('status', 'in', ['invited', 'active']).where('id', '<>', target.id).executeTakeFirst();
    if (clash) throw new AccessError(clash.status === 'active' ? `${email} is already a member.` : `${email} has already been invited. You can send the invitation again from the list.`);

    // A pending reset keeps the owner's name (same person, new address); only an unaccepted first claim may still correct it.
    const shown = how === 'claimed' || (how === 'corrected' && !target.previous_clerk_user_id) ? name : target.name;
    const summary = how === 'claimed' ? `The first owner was set up: ${shown} (${email})`
      : how === 'corrected' ? `The owner invitation was changed to ${shown} (${email})`
      : `The owner's sign-in was reset for ${shown} (${email}). Previous account: ${target.clerk_user_id}`;
    const t = target;
    return {
      actorId: t.id, summary,
      run: async (tx2: Tx) => {
        await tx2.updateTable('members').set((eb) => ({
          name: shown, email, status: 'invited', invited_by: null, clerk_invitation_id: null,
          invited_at: now, expires_at: new Date(now.getTime() + INVITE_DAYS * DAY), revision: eb('revision', '+', 1),
          ...(how === 'relinked' ? { previous_clerk_user_id: t.clerk_user_id, clerk_user_id: null } : {}),
        })).where('id', '=', t.id).execute();
        return how;
      },
    };
  });
}
