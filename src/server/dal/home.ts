import type { Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import type { Member } from '../access';
import { withMemberLock } from './action';
import { assertInTree } from './members';
import { assertCan } from './tree';

/** A member's own Home Person. Clearing stores '', which is not null, so an old choice saved in a browser is never copied back. */
export async function setHomePerson(d: Kysely<Database>, member: Member, person: string | null, opts: { onlyIfNeverSet?: boolean } = {}): Promise<void> {
  assertCan(member, 'read');
  await withMemberLock(d, member, async (tx) => {
    if (person !== null) await assertInTree(tx, person);
    let update = tx.updateTable('members').set({ home_person: person ?? '' }).where('id', '=', member.id);
    if (opts.onlyIfNeverSet) update = update.where('home_person', 'is', null);   // decided here, not by what a page showed earlier
    await update.execute();
  });
}
