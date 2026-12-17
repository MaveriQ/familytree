import type { Kysely } from 'kysely';
import { db } from '@/db/client';
import type { Database } from '@/db/schema';
import { ALL_ACTIONS, accessFor, type Action, type Member } from '../access';
import { currentMember } from './member';

/** Everything a page, route or server action does starts here: who is acting, and the database. */
export async function asMember<T>(fn: (d: Kysely<Database>, member: Member) => Promise<T>): Promise<T> {
  const d = db();
  return fn(d, await currentMember(d));
}

/** What this member may do, for showing or hiding links. The check itself is always made again where the work is done. */
export function permissionsOf(member: Member): Action[] {
  const a = accessFor(member, { people: new Map(), families: new Map() });
  return ALL_ACTIONS.filter((x) => a.can(x));
}
