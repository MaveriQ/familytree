import { sql, type Kysely } from 'kysely';
import type { Database } from '../../src/db/schema';

/**
 * Makes the three built-in members usable as test accounts: each active, with an account id (test-owner, test-editor,
 * test-viewer) and an example.com address. Every other member is deleted. Callers must have emptied `actions` and `imports` first.
 */
export async function activateTestMembers(d: Kysely<Database>): Promise<void> {
  await d.transaction().execute(async (tx) => {
    await sql`alter table members disable trigger user`.execute(tx);
    await sql`delete from members where id not in ('local-owner', 'local-editor', 'local-viewer')`.execute(tx);
    for (const role of ['owner', 'editor', 'viewer']) {
      await sql`update members set status = 'active', removed_at = null, clerk_user_id = ${`test-${role}`}, email = ${`${role}@example.com`},
        invited_by = null, invited_at = null, expires_at = null, joined_at = null, revision = 0, previous_clerk_user_id = null,
        clerk_invitation_id = null where id = ${`local-${role}`}`.execute(tx);
    }
    await sql`alter table members enable trigger user`.execute(tx);
  });
}
