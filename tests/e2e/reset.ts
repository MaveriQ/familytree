import { readFileSync } from 'node:fs';
import { sql } from 'kysely';
import { makeDb } from '../../src/db/client';
import { importIntoEmptyTree } from '../../src/server/dal/imports';
import { activateTestMembers } from '../db/test-members';

/** The only database the browser tests may empty. */
export const E2E_DB = 'familytree_e2e';

/**
 * Empties the browser-test database and puts the sample tree back. It reads only the url it is given
 * (E2E_DATABASE_URL by default), never DATABASE_URL, and refuses any database not named familytree_e2e.
 */
export async function resetE2eDatabase(url: string | undefined = process.env.E2E_DATABASE_URL): Promise<void> {
  if (!url) throw new Error('E2E_DATABASE_URL is not set, so there is no browser-test database to reset.');
  const d = makeDb(url);
  try {
    const { rows } = await sql<{ name: string }>`select current_database() as name`.execute(d);
    if (rows[0].name !== E2E_DB) throw new Error(`Refusing to reset "${rows[0].name}": only ${E2E_DB} may be reset.`);
    await d.transaction().execute(async (tx) => {
      await sql`truncate change_proposals, contribution_origins, family_children, family_partners, families, people, records, changes, imports, actions, pending_revocations restart identity cascade`.execute(tx);
      await sql`alter table tree_info disable trigger user`.execute(tx);
      await sql`update tree_info set header = '[]', schema = '[]', start_person = null`.execute(tx);
      await sql`alter table tree_info enable trigger user`.execute(tx);
    });
    await activateTestMembers(d);   // the three test members, each with a test account, and nobody else
    // Neither needs an action. The tour counts as seen, so it covers no other test's page.
    await sql`update members set home_person = null, tour_seen_at = now()`.execute(d);
    await importIntoEmptyTree(d, { id: 'local-owner', name: 'Local owner', role: 'owner' }, 'sample.ged', readFileSync('tests/fixtures/sample.ged'), false);
  } finally {
    await d.destroy();
  }
}
