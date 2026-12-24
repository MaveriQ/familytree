import type { Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import type { Member } from '../access';
import { Forbidden } from '../errors';
import { withMemberLock } from './action';

/** Whether an editor has seen the tour of the tree page. `false` asks to see it again. */
export async function setTourSeen(d: Kysely<Database>, member: Member, seen: boolean): Promise<void> {
  if (member.role !== 'editor') throw new Forbidden();
  await withMemberLock(d, member, async (tx) => {
    await tx.updateTable('members').set({ tour_seen_at: seen ? new Date() : null }).where('id', '=', member.id).execute();
  });
}
