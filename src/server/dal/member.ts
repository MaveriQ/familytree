import type { Kysely } from 'kysely';
import { db } from '@/db/client';
import type { Database } from '@/db/schema';
import type { Member, Role } from '../access';

/**
 * The stand-in for sign-in (Plan 3 replaces this one function). Acts as FAMILY_ACT_AS (owner by default).
 * The role is read from the database on every call, so a changed role takes effect on the next request.
 */
export async function currentMember(d: Kysely<Database> = db()): Promise<Member> {
  const role = process.env.FAMILY_ACT_AS ?? 'owner';
  if (!['owner', 'editor', 'viewer'].includes(role)) throw new Error(`FAMILY_ACT_AS must be owner, editor or viewer, not "${role}".`);
  const m = await d.selectFrom('members').selectAll().where('id', '=', `local-${role}`).executeTakeFirst();
  if (!m) throw new Error(`There is no member "local-${role}". Run npm run db:migrate.`);
  return { id: m.id, name: m.name, role: m.role as Role };
}
