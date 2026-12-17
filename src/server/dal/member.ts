import { sql, type Kysely } from 'kysely';
import { db } from '@/db/client';
import type { Database } from '@/db/schema';
import { currentIdentity, verifiedEmails } from '../auth/identity';
import type { Member, Role } from '../access';
import { AccessError, NotAMember, NotSignedIn } from '../errors';
import { acceptInvitation, pendingInvitationFor, type Waiting } from './members';

export type Visitor =
  | { kind: 'signed-out' }
  | { kind: 'stranger'; userId: string }
  | { kind: 'member'; member: Member };

/** The name of the database this connection is to. Only the data layer may ask. */
export async function databaseName(d: Kysely<Database>): Promise<string> {
  const { rows } = await sql<{ name: string }>`select current_database() as name`.execute(d);
  return rows[0].name;
}

/**
 * Who is making this request: nobody, someone signed in who is not a member, or an active member.
 * The role is read from the database on every call and never cached, so a removal or a changed role
 * takes effect on the very next request.
 */
export async function whoIsVisiting(d: Kysely<Database> = db()): Promise<Visitor> {
  const who = await currentIdentity(() => databaseName(d));
  if (!who) return { kind: 'signed-out' };
  const m = await d.selectFrom('members').select(['id', 'name', 'role', 'revision'])
    .where('clerk_user_id', '=', who.userId).where('status', '=', 'active').executeTakeFirst();
  return m ? { kind: 'member', member: { id: m.id, name: m.name, role: m.role as Role, revision: m.revision ?? 0 } } : { kind: 'stranger', userId: who.userId };
}

/** The acting member, or a refusal: `NotSignedIn` for nobody, `NotAMember` for a stranger. */
export async function currentMember(d: Kysely<Database> = db()): Promise<Member> {
  const v = await whoIsVisiting(d);
  if (v.kind === 'signed-out') throw new NotSignedIn();
  if (v.kind === 'stranger') throw new NotAMember();
  return v.member;
}

/**
 * The signed-in visitor joins the invitation they were shown. Null means they joined. A refused join returns the message and the
 * invitation as it stands now, so the person can decide again with what is true.
 */
export async function joinAsVisitor(shown: { id: string; revision: number }, d: Kysely<Database> = db()): Promise<{ error: string; current: Waiting | null } | null> {
  const v = await whoIsVisiting(d);
  if (v.kind === 'signed-out') throw new NotSignedIn();
  if (v.kind === 'member') return { error: 'You are already a member of this family tree.', current: null };
  const emails = await verifiedEmails();
  try { await acceptInvitation(d, v.userId, emails, shown); return null; }
  catch (e) {
    if (!(e instanceof AccessError)) throw e;
    return { error: e.message, current: await pendingInvitationFor(d, emails) };
  }
}
